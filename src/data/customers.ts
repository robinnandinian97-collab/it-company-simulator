/**
 * Kundenstamm. Der Status entwickelt sich im Spiel (Interessent → Kunde → Stammkunde);
 * ab Phase 5 entstehen aus Kundenanfragen Tickets und Aufträge.
 */
export type CustomerStatus = 'lead' | 'interessent' | 'kunde' | 'stammkunde';

export interface CustomerDef {
  id: string;
  name: string;
  branch: string;
  contact: string;
  address: string;
  employees: number;
  /** erst ab dieser Unternehmensstufe erreichbar (größere Kunden) */
  minLevel?: number;
  /** Großkunde: höhere Vergütung */
  large?: boolean;
  /** IT-Ausstattung laut Erstgespräch */
  infrastructure: string[];
  notes: string;
}

export const CUSTOMERS: CustomerDef[] = [
  {
    id: 'baeckerei-schmitz',
    name: 'Bäckerei Schmitz',
    branch: 'Handwerk / Lebensmittel',
    contact: 'Maria Schmitz (Inhaberin)',
    address: 'Venloer Straße 112, Köln',
    employees: 9,
    infrastructure: ['1 Büro-PC (Buchhaltung)', '2 Kassensysteme', 'DSL-Router', 'Multifunktionsdrucker'],
    notes: 'Büro-PC piept 3× beim Start, kein Bild. Gerät wird in die Werkstatt gebracht.',
  },
  {
    id: 'kanzlei-becker',
    name: 'Kanzlei Becker & Partner',
    branch: 'Rechtsberatung',
    contact: 'Dr. Jonas Becker',
    address: 'Hohenzollernring 48, Köln',
    employees: 14,
    infrastructure: ['12 Arbeitsplätze', 'Fileserver (veraltet)', 'Kein Backup-Konzept'],
    notes: 'Kontakt über das Gründerzentrum. Interesse an Datensicherung und DSGVO-konformer IT.',
  },
  {
    id: 'praxis-yilmaz',
    name: 'Zahnarztpraxis Dr. Yilmaz',
    branch: 'Gesundheitswesen',
    contact: 'Dr. Elif Yilmaz',
    address: 'Neusser Straße 230, Köln',
    employees: 7,
    infrastructure: ['5 Behandlungs-PCs', 'Röntgensystem mit eigenem Server', 'WLAN für Patienten (ungetrennt!)'],
    notes: 'Patienten-WLAN hängt im selben Netz wie die Praxis-PCs – Sicherheitsrisiko. Empfehlung: VLAN-Trennung.',
  },
  {
    id: 'steuer-wagner',
    name: 'Steuerbüro Wagner',
    branch: 'Steuerberatung',
    contact: 'Petra Wagner',
    address: 'Bonner Straße 77, Köln',
    employees: 11,
    infrastructure: ['10 Arbeitsplätze', 'Windows-Domäne mit Domain Controller', 'Netzwerkdrucker im Flur'],
    notes: 'Hoher Druckbedarf zum Monatsende. Mitarbeitende sperren sich gelegentlich aus.',
  },
  {
    id: 'architekt-lindner',
    name: 'Architekturbüro Lindner',
    branch: 'Architektur',
    contact: 'Tobias Lindner',
    address: 'Aachener Straße 301, Köln',
    employees: 6,
    infrastructure: ['5 CAD-Workstations', 'NAS für Projektdaten', 'Plotter'],
    notes: 'Braucht leistungsstarke Rechner mit Grafikkarte.',
  },
  {
    id: 'fahrschule-oezdemir',
    name: 'Fahrschule Özdemir',
    branch: 'Bildung',
    contact: 'Murat Özdemir',
    address: 'Kalker Hauptstraße 140, Köln',
    employees: 5,
    infrastructure: ['3 Büro-PCs', 'Theorie-Schulungsraum mit Beamer', 'DSL-Router'],
    notes: 'Kein eigener IT-Ansprechpartner – Fernwartung bevorzugt.',
  },
  {
    id: 'rhein-logistik',
    name: 'Rhein-Logistik GmbH',
    branch: 'Logistik / Lagerhaltung',
    contact: 'Sabine Kerkhoff (IT-Leitung)',
    address: 'Industriestraße 40, Köln-Niehl',
    employees: 85,
    minLevel: 3,
    large: true,
    infrastructure: ['2 Lagerhallen mit WLAN-Scannern', '45 Arbeitsplätze', 'Server-Cluster (Virtualisierung)', 'Standortvernetzung per VPN'],
    notes: 'Großkunde: erwartet schnelle Reaktionszeiten und saubere Dokumentation.',
  },
  {
    id: 'gesundheitszentrum-sued',
    name: 'Gesundheitszentrum Köln-Süd',
    branch: 'Gesundheitswesen',
    contact: 'Dr. Henrik Vogt (Verwaltungsleitung)',
    address: 'Bonner Straße 210, Köln',
    employees: 120,
    minLevel: 4,
    large: true,
    infrastructure: ['3 Etagen mit 60 Arbeitsplätzen', 'Praxisverwaltungssystem', 'Eigener Serverraum', 'Hohe Datenschutzanforderungen (DSGVO, §203 StGB)'],
    notes: 'Großkunde mit sensiblen Patientendaten – Sicherheit hat Vorrang.',
  },
];

/** Ist der Kunde auf der aktuellen Unternehmensstufe erreichbar? */
export const customerAvailable = (level: number, c: CustomerDef): boolean => (c.minLevel ?? 1) <= level;

export const STATUS_LABEL: Record<CustomerStatus, string> = {
  lead: 'Kontakt',
  interessent: 'Interessent',
  kunde: 'Kunde',
  stammkunde: 'Stammkunde',
};
