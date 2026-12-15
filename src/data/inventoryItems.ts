import type { InvCategory, InvItemDef, InvRarity, PlayerInvState } from '@/types/inventory';

/**
 * Gegenstandskatalog des Spielerinventars (Erweiterung W). Fiktive Spielgegenstände; Werte sind Spielwerte.
 * Neue Gegenstände nur hier eintragen – Logik (src/systems/inventory) und Oberfläche lesen alles aus dem Katalog.
 */

/** Plätze im Inventarraster */
export const INV_GRID = 30;
/** Plätze der Schnellzugriffsleiste */
export const HOTBAR_SIZE = 5;
/** Tragfähigkeit ohne Tasche (Hosen-/Jackentaschen), kg */
export const BASE_CARRY = 6;
/** Privatverkauf sauberer Gegenstände: Anteil vom Richtwert */
export const RESALE_FACTOR = 0.55;

export const CATEGORY_LABEL: Record<InvCategory, string> = {
  werkzeug: 'Werkzeuge',
  elektronik: 'Elektronik',
  computer: 'Computer',
  datentraeger: 'Datenträger',
  wertsache: 'Wertgegenstände',
  ausruestung: 'Ausrüstung',
  sonstiges: 'Sonstiges',
};
export const CATEGORY_ORDER: InvCategory[] = ['werkzeug', 'elektronik', 'computer', 'datentraeger', 'wertsache', 'ausruestung', 'sonstiges'];

export const RARITY_LABEL: Record<InvRarity, string> = {
  gewoehnlich: 'Gewöhnlich',
  ungewoehnlich: 'Ungewöhnlich',
  selten: 'Selten',
  episch: 'Episch',
  legendaer: 'Legendär',
};
/** Farbe je Seltenheit (Rahmen, Schrift) */
export const RARITY_COLOR: Record<InvRarity, string> = {
  gewoehnlich: '#9aa6b5',
  ungewoehnlich: '#4fd08a',
  selten: '#4ea4ff',
  episch: '#b678ff',
  legendaer: '#ffb53b',
};

const item = (d: InvItemDef): InvItemDef => d;

export const INV_ITEMS: Record<string, InvItemDef> = Object.fromEntries(
  [
    // ---------------------------------------------------------------- Werkzeuge
    item({ id: 'taschenlampe', name: 'Taschenlampe', category: 'werkzeug', rarity: 'gewoehnlich', weight: 0.25, value: 25, stack: 1, icon: 'flashlight', use: 'licht', desc: 'Kompakte LED-Lampe mit engem Lichtkegel. Hilft im Dunkeln – ist aber von draußen gut zu sehen.' }),
    item({ id: 'kopflampe', name: 'Kopflampe', category: 'werkzeug', rarity: 'ungewoehnlich', weight: 0.12, value: 45, stack: 1, icon: 'headlamp', use: 'licht', desc: 'Gedimmtes Rotlicht, beide Hände bleiben frei. Fällt weniger auf als eine Taschenlampe.' }),
    item({ id: 'dietrich', name: 'Dietrich-Set', category: 'werkzeug', rarity: 'ungewoehnlich', weight: 0.15, value: 60, stack: 1, icon: 'lockpick', use: 'werkzeug', desc: 'Spanner und Haken in einer Stofftasche. Wird an Türschlössern eingesetzt (Spielgegenstand).' }),
    item({ id: 'glasschneider', name: 'Fensterkeil', category: 'werkzeug', rarity: 'ungewoehnlich', weight: 0.3, value: 35, stack: 1, icon: 'wedge', use: 'werkzeug', desc: 'Flacher Kunststoffkeil für gekippte Fenster. Wird an Fenstern eingesetzt (Spielgegenstand).' }),
    item({ id: 'schraubendreher', name: 'Schraubendreher-Set', category: 'werkzeug', rarity: 'gewoehnlich', weight: 0.4, value: 18, stack: 1, icon: 'screwdriver', use: 'werkzeug', desc: 'Präzisions-Bits für Gehäuse und Abdeckungen.' }),

    // ---------------------------------------------------------------- Ausrüstung
    item({ id: 'handschuhe', name: 'Handschuhe', category: 'ausruestung', rarity: 'gewoehnlich', weight: 0.08, value: 15, stack: 1, icon: 'gloves', use: 'tragen', desc: 'Dünne, schwarze Arbeitshandschuhe. Getragen hinterlässt du keine Spuren.' }),
    item({ id: 'leise-schuhe', name: 'Leise Sneaker', category: 'ausruestung', rarity: 'ungewoehnlich', weight: 0.7, value: 80, stack: 1, icon: 'shoes', use: 'tragen', desc: 'Weiche Sohlen – Schritte sind deutlich leiser.' }),
    item({ id: 'umhaengetasche', name: 'Umhängetasche', category: 'ausruestung', rarity: 'gewoehnlich', weight: 0.5, value: 30, stack: 1, icon: 'satchel', use: 'tasche', carry: 6, nightBag: { slots: 1, weight: 3 }, desc: 'Schlichte Tasche über der Schulter. +6 kg Tragfähigkeit; beim Einbruch 1 Platz und 3 kg mehr.' }),
    item({ id: 'rucksack', name: 'Rucksack', category: 'ausruestung', rarity: 'ungewoehnlich', weight: 1.1, value: 70, stack: 1, icon: 'backpack', use: 'tasche', carry: 18, nightBag: { slots: 3, weight: 8 }, desc: 'Gepolsterter Laptop-Rucksack. +18 kg Tragfähigkeit; beim Einbruch 3 Plätze und 8 kg mehr.' }),

    // ---------------------------------------------------------------- Elektronik
    item({ id: 'firmenhandy', name: 'Firmenhandy', category: 'elektronik', rarity: 'gewoehnlich', weight: 0.2, value: 0, stack: 1, icon: 'phone', use: 'karte', noSell: true, desc: 'Dein Diensthandy mit Stadtplan und Navigation.' }),
    item({ id: 'smartphone', name: 'Smartphone', category: 'elektronik', rarity: 'ungewoehnlich', weight: 0.19, value: 240, stack: 1, icon: 'phone', use: 'analyse', desc: 'Gesperrtes Smartphone. Verkaufswert oder – am eigenen PC – Daten.' }),
    item({ id: 'tablet', name: 'Tablet', category: 'elektronik', rarity: 'ungewoehnlich', weight: 0.5, value: 210, stack: 1, icon: 'tablet', use: 'analyse', desc: '10-Zoll-Tablet mit Hülle. Am eigenen PC lässt sich prüfen, was darauf ist.' }),
    item({ id: 'spielkonsole', name: 'Spielkonsole', category: 'elektronik', rarity: 'selten', weight: 3.2, value: 320, stack: 1, icon: 'console', desc: 'Aktuelle Konsole samt Controller. Sperrig, aber gut verkäuflich.' }),
    item({ id: 'fernseher', name: 'Flachbildfernseher', category: 'elektronik', rarity: 'ungewoehnlich', weight: 9.5, value: 360, stack: 1, icon: 'tablet', desc: '50-Zoll-Fernseher ohne Standfuß. Sperrig und schwer – nur mit Rucksack zu tragen.' }),
    item({ id: 'kopfhoerer', name: 'Kopfhörer', category: 'elektronik', rarity: 'ungewoehnlich', weight: 0.3, value: 140, stack: 1, icon: 'headphones', desc: 'Kabellose Over-Ear-Kopfhörer mit Geräuschunterdrückung.' }),
    item({ id: 'smartwatch', name: 'Smartwatch', category: 'elektronik', rarity: 'selten', weight: 0.05, value: 260, stack: 1, icon: 'watch', desc: 'Fitness-Uhr mit Edelstahlarmband.' }),

    // ---------------------------------------------------------------- Computer
    item({ id: 'laptop', name: 'Laptop', category: 'computer', rarity: 'ungewoehnlich', weight: 1.9, value: 420, stack: 1, icon: 'laptop', use: 'analyse', desc: 'Büro-Notebook. Guter Verkaufswert – vielleicht mit interessanten Daten.' }),
    item({ id: 'gaming-laptop', name: 'Gaming-Laptop', category: 'computer', rarity: 'selten', weight: 2.8, value: 1100, stack: 1, icon: 'laptop-gaming', use: 'analyse', desc: 'Leistungsstarkes Notebook mit RGB-Tastatur.' }),
    item({ id: 'pc-tower', name: 'PC-Gehäuse', category: 'computer', rarity: 'ungewoehnlich', weight: 8.5, value: 520, stack: 1, icon: 'hdd', use: 'analyse', desc: 'Desktop-PC aus einem Arbeitszimmer. Schwer, aber mit Festplatte voller Daten.' }),
    item({ id: 'grafikkarte', name: 'Grafikkarte', category: 'computer', rarity: 'selten', weight: 1.2, value: 480, stack: 1, icon: 'gpu', desc: 'Ausgebaute Grafikkarte mit zwei Lüftern.' }),
    item({ id: 'ram-riegel', name: 'RAM-Riegel', category: 'computer', rarity: 'gewoehnlich', weight: 0.03, value: 45, stack: 8, icon: 'ram', desc: 'DDR4-Arbeitsspeicher, 16 GB.' }),

    // ---------------------------------------------------------------- Datenträger
    item({ id: 'usb-stick', name: 'USB-Stick', category: 'datentraeger', rarity: 'gewoehnlich', weight: 0.01, value: 6, stack: 1, icon: 'usb', use: 'analyse', desc: 'Unbeschrifteter Stick. Was darauf ist, zeigt erst die Datenträger-Analyse am eigenen PC.' }),
    item({ id: 'externe-festplatte', name: 'Externe Festplatte', category: 'datentraeger', rarity: 'ungewoehnlich', weight: 0.22, value: 55, stack: 1, icon: 'hdd', use: 'analyse', desc: '2,5-Zoll-Festplatte im Gehäuse. Fotos, Backups – oder nichts.' }),
    item({ id: 'sd-karte', name: 'SD-Karte', category: 'datentraeger', rarity: 'gewoehnlich', weight: 0.002, value: 4, stack: 1, icon: 'sdcard', use: 'analyse', desc: 'Speicherkarte aus einer Kamera.' }),

    // ---------------------------------------------------------------- Wertgegenstände
    item({ id: 'bargeld', name: 'Bargeld', category: 'wertsache', rarity: 'gewoehnlich', weight: 0.001, value: 1, stack: 100000, icon: 'cash', use: 'einzahlen', desc: 'Scheine und Münzen. Menge = Betrag in Euro.' }),
    item({ id: 'geldboerse', name: 'Geldbörse', category: 'wertsache', rarity: 'gewoehnlich', weight: 0.15, value: 10, stack: 1, icon: 'wallet', use: 'oeffnen', desc: 'Lederbörse. Öffnen zeigt, wie viel Bargeld darin steckt.' }),
    item({ id: 'ring', name: 'Goldring', category: 'wertsache', rarity: 'selten', weight: 0.01, value: 380, stack: 1, icon: 'ring', desc: 'Schmaler Ring, 585er Gold.' }),
    item({ id: 'halskette', name: 'Halskette', category: 'wertsache', rarity: 'selten', weight: 0.02, value: 450, stack: 1, icon: 'necklace', desc: 'Silberkette mit Anhänger.' }),
    item({ id: 'armbanduhr', name: 'Armbanduhr', category: 'wertsache', rarity: 'episch', weight: 0.15, value: 1600, stack: 1, icon: 'watch', desc: 'Automatikuhr einer Traditionsmarke (fiktiv).' }),

    // ---------------------------------------------------------------- Sonstiges
    item({ id: 'schluesselbund', name: 'Schlüsselbund', category: 'sonstiges', rarity: 'gewoehnlich', weight: 0.1, value: 0, stack: 1, icon: 'keys', noSell: true, desc: 'Schlüssel für Firma, Keller und Firmenwagen.' }),
    item({ id: 'energydrink', name: 'Energydrink', category: 'sonstiges', rarity: 'gewoehnlich', weight: 0.27, value: 2, stack: 6, icon: 'can', use: 'trinken', desc: 'Koffein für lange Nächte.' }),
    item({ id: 'notizbuch', name: 'Notizbuch', category: 'sonstiges', rarity: 'gewoehnlich', weight: 0.2, value: 3, stack: 1, icon: 'notebook', desc: 'Kariertes Notizbuch mit Stift.' }),
  ].map((d) => [d.id, d]),
);

/** Startausrüstung jedes Spielstands */
export const STARTER_ITEMS: { def: string; qty: number }[] = [
  { def: 'firmenhandy', qty: 1 },
  { def: 'schluesselbund', qty: 1 },
  { def: 'energydrink', qty: 2 },
];

export function createPlayerInvState(): PlayerInvState {
  const items = STARTER_ITEMS.map((s, i) => ({ uid: `inv-${i + 1}`, def: s.def, qty: s.qty, slot: i }));
  return {
    items,
    hotbar: [items[0].uid, null, null, null, null],
    selected: -1,
    bag: null,
    worn: [],
    lightOn: null,
    dropped: [],
    boostUntil: 0,
    seq: items.length,
  };
}
