/**
 * Wirtschaftsdaten: laufende Kosten, Firmenausbauten und Reputationsstufen.
 * Ein Spielmonat hat 30 Tage. Monatliche Kosten werden am Ende jedes 30. Tages gebucht.
 */
export const DAYS_PER_MONTH = 30;

export interface FixedCost {
  id: string;
  label: string;
  /** Betrag pro Monat in Euro */
  monthly: number;
}

export const MONTHLY_COSTS: FixedCost[] = [
  { id: 'rent', label: 'Miete Büro & Werkstatt', monthly: 1200 },
  { id: 'internet', label: 'Internet & Telefonie', monthly: 69 },
  { id: 'insurance', label: 'Betriebs- und Elektronikversicherung', monthly: 85 },
];

/** Stromverbrauch pro Tag in kWh je Bereich, Preis pro kWh */
export const POWER = {
  pricePerKwh: 0.32,
  areas: [
    { id: 'office', label: 'Büro, Licht & Arbeitsplätze', kwhPerDay: 9 },
    { id: 'workshop', label: 'Werkstatt & Labor', kwhPerDay: 5 },
    { id: 'server', label: 'Serverraum inkl. Klima (24/7)', kwhPerDay: 14 },
  ],
};

export interface UpgradeDef {
  id: string;
  name: string;
  category: 'Werkstatt' | 'Büro' | 'Infrastruktur' | 'Marketing';
  price: number;
  /** benötigte Unternehmensstufe */
  level: number;
  description: string;
  effect: string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'coffee-premium',
    name: 'Kaffeebar Premium',
    category: 'Büro',
    price: 180,
    level: 1,
    description: 'Hochwertige Bohnen und Milchaufschäumer für Team und Kunden.',
    effect: 'Der Tempo-Bonus durch Kaffee hält 3 statt 1,5 Minuten.',
  },
  {
    id: 'website',
    name: 'Firmenwebsite',
    category: 'Marketing',
    price: 650,
    level: 1,
    description: 'Professioneller Webauftritt mit Leistungsübersicht und Kontaktformular.',
    effect: 'Sofort +5 Reputation – Interessenten finden dich leichter.',
  },
  {
    id: 'diag-pro',
    name: 'Diagnose-Software Pro',
    category: 'Werkstatt',
    price: 420,
    level: 2,
    description: 'Lizenz für automatisierte Hardware-Testsuiten am Prüfstand.',
    effect: 'Alle Tests am Prüfstand dauern nur noch halb so lange.',
  },
  {
    id: 'energy-led',
    name: 'Energiesparpaket',
    category: 'Infrastruktur',
    price: 900,
    level: 2,
    description: 'LED-Panels mit Präsenzmeldern und effizientere Klimaregelung im Serverraum.',
    effect: 'Die Stromkosten sinken dauerhaft um 20 %.',
  },
];

export const REPUTATION_TIERS = [
  { min: 0, label: 'Unbekannt' },
  { min: 15, label: 'Neuling' },
  { min: 30, label: 'Lokal bekannt' },
  { min: 50, label: 'Geschätzter Partner' },
  { min: 75, label: 'Etabliertes Systemhaus' },
  { min: 90, label: 'Branchenreferenz' },
];

export const reputationTier = (rep: number): string =>
  [...REPUTATION_TIERS].reverse().find((t) => rep >= t.min)?.label ?? REPUTATION_TIERS[0].label;
