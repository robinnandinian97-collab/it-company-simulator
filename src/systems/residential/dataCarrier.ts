import { gameStore } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { RES_HOUSE_BY_ID, RES_UNITS } from '@/data/residential';
import { INV_ITEMS } from '@/data/inventoryItems';
import { addHeat, rateFor, round2 } from '@/systems/underground/model';
import { bookLedger } from '@/systems/underground/risk';
import { findEntry } from '@/systems/inventory/inventory';
import { hash01 } from './schedule';
import { homeNote } from './burglary';

/**
 * DATENTRÄGER-ANALYSE (Erweiterung W7) – was auf gefundenen USB-Sticks, Festplatten, Speicherkarten, Smartphones,
 * Tablets, Laptops und PCs ist. Rein fiktive Spielmechanik: keine echten Wallets, Daten oder Verfahren.
 *
 * Der Inhalt steht mit dem Fund fest (Zufallswert `seed` aus W6) und wird erst am eigenen PC (NexOS-App
 * „Datenträger-Analyse“) sichtbar. Mögliche Ergebnisse: seltenes Krypto-Wallet (NXC, sehr unterschiedliche Werte),
 * Fotos, Dokumente, private Dateien, ein Hinweis auf einen Ersatzschlüssel (neuer Zugang für einen späteren Einbruch),
 * uninteressante Dateien, leer, beschädigt bzw. gesperrt.
 */

export type CarrierResult = 'wallet' | 'fotos' | 'dokumente' | 'privat' | 'hinweis' | 'uninteressant' | 'leer' | 'defekt';

export interface CarrierContent {
  result: CarrierResult;
  title: string;
  text: string;
  files: string[];
  /** Guthaben des Wallets (NXC), sonst 0 */
  nxc: number;
  /** Hinweis: Wohnung, für die ein Ersatzschlüssel versteckt ist */
  hintUnit?: string;
}

const st = () => gameStore.getState();

/** Untersuchbare Datenträger und Geräte */
export const CARRIERS = ['usb-stick', 'sd-karte', 'externe-festplatte', 'smartphone', 'tablet', 'laptop', 'gaming-laptop', 'pc-tower'];

/** Wahrscheinlichkeiten je Art (Summe 1) */
export const CARRIER_ODDS: Record<string, Partial<Record<CarrierResult, number>>> = {
  'usb-stick': { wallet: 0.045, fotos: 0.21, dokumente: 0.18, privat: 0.1, hinweis: 0.04, uninteressant: 0.2, leer: 0.13, defekt: 0.095 },
  'sd-karte': { wallet: 0.01, fotos: 0.55, privat: 0.1, uninteressant: 0.09, leer: 0.15, defekt: 0.1 },
  'externe-festplatte': { wallet: 0.06, fotos: 0.3, dokumente: 0.22, hinweis: 0.04, uninteressant: 0.2, leer: 0.08, defekt: 0.1 },
  smartphone: { wallet: 0.03, fotos: 0.33, privat: 0.2, hinweis: 0.05, uninteressant: 0.17, defekt: 0.22 },
  tablet: { wallet: 0.02, fotos: 0.3, privat: 0.18, hinweis: 0.03, uninteressant: 0.27, defekt: 0.2 },
  laptop: { wallet: 0.07, dokumente: 0.3, fotos: 0.2, hinweis: 0.05, privat: 0.1, uninteressant: 0.2, leer: 0.03, defekt: 0.05 },
  'gaming-laptop': { wallet: 0.08, dokumente: 0.15, fotos: 0.15, hinweis: 0.03, privat: 0.12, uninteressant: 0.4, leer: 0.02, defekt: 0.05 },
  'pc-tower': { wallet: 0.08, dokumente: 0.32, fotos: 0.22, hinweis: 0.05, privat: 0.1, uninteressant: 0.15, leer: 0.03, defekt: 0.05 },
};

/** Analysedauer (Sekunden Echtzeit) */
export const analysisSeconds = (def: string): number => (def === 'pc-tower' || def.includes('laptop') ? 8 : def === 'externe-festplatte' ? 7 : def === 'smartphone' || def === 'tablet' ? 6 : 4);

function rng(seed: number): () => number {
  let a = seed >>> 0 || 11;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wallet-Guthaben: meist wenig, selten viel */
export function walletAmount(r: () => number): number {
  const x = r();
  if (x < 0.7) return round2(0.4 + r() * 4.6);
  if (x < 0.95) return round2(5 + r() * 35);
  return round2(40 + r() * 220);
}

const FILES: Record<CarrierResult, string[][]> = {
  wallet: [['wallet.nxc', 'backup_seed.txt', 'Urlaub_2025.jpg'], ['nxc-wallet.dat', 'readme.txt'], ['Wallet/keystore.nxc', 'Steuer_2024.pdf']],
  fotos: [['DSC_0412.jpg', 'DSC_0413.jpg', 'Hochzeit/…', 'Urlaub Ostsee/…'], ['IMG_2208.jpg', 'Kindergeburtstag/…', 'Garten 2025/…'], ['Scan_Familienalbum_01.png', 'Scan_Familienalbum_02.png']],
  dokumente: [['Lebenslauf.docx', 'Kündigung_Mietvertrag.pdf', 'Rezepte.txt'], ['Steuerbescheid_2024.pdf', 'Kfz-Versicherung.pdf', 'Haushaltsbuch.xlsx'], ['Bachelorarbeit_final_v7.docx', 'Literatur.bib']],
  privat: [['Tagebuch.txt', 'Briefe/…'], ['Chatverlauf_Export.html', 'Sprachnachrichten/…'], ['Bewerbung_geheim.docx', 'Liste.txt']],
  hinweis: [['Notizen.txt', 'Einkaufsliste.txt', 'Für_Oma.txt']],
  uninteressant: [['Treiber_Drucker.exe', 'setup.msi', 'tmp/…'], ['Musik/…', 'Playlist.m3u'], ['Präsentation_Vertrieb_Q3.pptx', 'Logo_final_final.png']],
  leer: [[]],
  defekt: [[]],
};

/** Inhalt eines Fundes (reproduzierbar aus Art und Zufallswert) */
export function carrierContent(def: string, seed: number): CarrierContent {
  const odds = CARRIER_ODDS[def] ?? CARRIER_ODDS['usb-stick'];
  const r = rng(seed ^ 0x2545f491);
  let x = r();
  let result: CarrierResult = 'uninteressant';
  for (const [k, p] of Object.entries(odds) as [CarrierResult, number][]) {
    if ((x -= p) <= 0) {
      result = k;
      break;
    }
  }
  const files = FILES[result][Math.floor(r() * FILES[result].length)];
  const name = INV_ITEMS[def]?.name ?? 'Datenträger';
  const phone = def === 'smartphone' || def === 'tablet';
  switch (result) {
    case 'wallet': {
      const nxc = walletAmount(r);
      return { result, nxc, files, title: 'Krypto-Wallet gefunden', text: `Auf dem ${name} liegt eine Wallet-Datei (fiktive Währung NXC) mit einem Guthaben von ${nxc.toLocaleString('de-DE')} NXC.` };
    }
    case 'hinweis': {
      const unit = RES_UNITS[Math.floor(r() * RES_UNITS.length)];
      const h = RES_HOUSE_BY_ID.get(unit.house)!;
      return {
        result,
        nxc: 0,
        files,
        hintUnit: unit.id,
        title: 'Interessante Notiz',
        text: `In „Notizen.txt“ steht: „Ersatzschlüssel für ${unit.name} (${h.street} ${h.number}${h.units.length > 1 ? `, ${unit.label}` : ''}) liegt unter dem Blumentopf neben der Haustür.“`,
      };
    }
    case 'fotos':
      return { result, nxc: 0, files, title: 'Fotos', text: 'Hunderte private Fotos – für dich wertlos.' };
    case 'dokumente':
      return { result, nxc: 0, files, title: 'Dokumente', text: 'Briefe, Verträge und Rechnungen. Nichts, was sich zu Geld machen ließe.' };
    case 'privat':
      return { result, nxc: 0, files, title: 'Private Dateien', text: 'Tagebücher, Chatverläufe, Sprachnachrichten. Du schließt das Fenster schnell wieder.' };
    case 'leer':
      return { result, nxc: 0, files: [], title: 'Leer', text: 'Der Datenträger ist formatiert – keine Dateien.' };
    case 'defekt':
      return { result, nxc: 0, files: [], title: phone ? 'Gesperrt' : 'Beschädigt', text: phone ? 'Das Gerät ist mit PIN gesperrt und lässt sich nicht auslesen. Verkaufen kannst du es trotzdem.' : 'Lesefehler – der Datenträger ist beschädigt.' };
    default:
      return { result, nxc: 0, files, title: 'Uninteressant', text: 'Treiber, Musik, alte Präsentationen. Nichts Brauchbares.' };
  }
}

const seedOf = (def: string, data: Record<string, unknown> | undefined, uid: string): number => (typeof data?.seed === 'number' ? data.seed : Math.floor(hash01(uid.length, def.length, Number(uid.replace(/\D/g, '')) || 1) * 1e9));

/** Inhalt eines Inventareintrags (ohne ihn zu verändern) */
export function contentOf(uid: string): CarrierContent | null {
  const e = findEntry(st().playerInv, uid);
  if (!e || !CARRIERS.includes(e.def)) return null;
  return carrierContent(e.def, seedOf(e.def, e.data, uid));
}

/** Analyse abschließen (die Oberfläche wartet die Analysedauer ab): Ergebnis am Datenträger vermerken */
export function analyzeCarrier(uid: string): { ok: boolean; text: string; content?: CarrierContent } {
  const s = st();
  const e = findEntry(s.playerInv, uid);
  if (!e) return { ok: false, text: 'Der Datenträger ist nicht mehr in deinem Inventar.' };
  if (!CARRIERS.includes(e.def)) return { ok: false, text: 'Das ist kein Datenträger.' };
  if (e.qty !== 1) return { ok: false, text: 'Bitte einzeln analysieren.' };
  const c = carrierContent(e.def, seedOf(e.def, e.data, uid));
  if (!e.data?.analyzed) {
    s.updatePlayerInv((inv) => {
      const x = inv.items.find((y) => y.uid === uid)!;
      x.data = { ...(x.data ?? {}), seed: seedOf(e.def, e.data, uid), analyzed: true, res: c.result, nxc: c.nxc, ...(c.hintUnit ? { hint: c.hintUnit } : {}) };
    });
    sound(c.result === 'wallet' ? 'success' : 'click');
  }
  return { ok: true, text: c.title, content: c };
}

/** Wallet-Guthaben ins eigene (Keller-)Wallet übertragen – einmalig, erhöht den Ermittlungsdruck leicht */
export function claimCarrierWallet(uid: string): string | null {
  const s = st();
  const e = findEntry(s.playerInv, uid);
  if (!e || !e.data?.analyzed) return 'Erst analysieren.';
  if (e.data.res !== 'wallet') return 'Auf diesem Datenträger ist kein Wallet.';
  if (e.data.claimed) return 'Das Guthaben hast du schon übertragen.';
  if (!s.underground.owned) return 'Du hast noch kein eigenes Wallet (Kellerrechner ab Stufe 10).';
  const nxc = Number(e.data.nxc) || 0;
  s.updatePlayerInv((inv) => {
    const x = inv.items.find((y) => y.uid === uid)!;
    x.data = { ...(x.data ?? {}), claimed: true };
  });
  s.updateUnderground((u) => {
    bookLedger(u, 'hehler', `Wallet von ${INV_ITEMS[e.def].name} übertragen`, nxc, 0);
    addHeat(u, Math.min(6, 0.5 + nxc / 30));
  });
  sound('cash');
  notify(`${nxc.toLocaleString('de-DE')} NXC (≈ ${(nxc * rateFor(s.time.day)).toLocaleString('de-DE', { maximumFractionDigits: 0 })} €) ins eigene Wallet übertragen.`, 'success', 'Datenträger-Analyse');
  return null;
}

/** Hinweis auf einen Ersatzschlüssel übernehmen (neuer Zugang „Ersatzschlüssel“ an dieser Wohnung) */
export function takeCarrierHint(uid: string): string | null {
  const s = st();
  const e = findEntry(s.playerInv, uid);
  const unit = typeof e?.data?.hint === 'string' ? e.data.hint : null;
  if (!e || !unit) return 'Hier gibt es keinen Hinweis.';
  if (s.homes.keys[unit] !== undefined) return 'Den Hinweis hast du schon notiert.';
  s.updateHomes((h) => {
    h.keys[unit] = s.time.day;
  });
  const c = carrierContent(e.def, seedOf(e.def, e.data, uid));
  homeNote(unit, c.text.replace(/^In „Notizen.txt“ steht: /, 'Hinweis vom Datenträger: '));
  return null;
}

/** Wert der bisher gefundenen Wallets (für Statistik und Tests) */
export const walletValueEur = (nxc: number): number => round2(nxc * rateFor(st().time.day));
