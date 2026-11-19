export interface Mail {
  id: string;
  from: string;
  subject: string;
  /** Spieltag, an dem die Mail eintrifft */
  day: number;
  time: string;
  body: string[];
  /** dynamisch erzeugte Mail (z. B. Lieferbenachrichtigung) */
  kind?: 'lieferung' | 'bestellung';
}

export const MAILS: Mail[] = [
  {
    id: 'welcome',
    from: 'Gründerzentrum Köln <start@gruenderzentrum.example>',
    subject: 'Willkommen in Ihrem neuen Büro!',
    day: 1,
    time: '07:45',
    body: [
      'Herzlichen Glückwunsch zur Gründung von Nexus IT Systems!',
      'Ihre Räume sind bezugsfertig: Empfang, Hauptbüro, PC-Werkstatt, ein kleines Netzwerk-Labor und ein Serverraum. Schauen Sie sich in Ruhe um – in der Werkstatt liegt bereits Hardware für die ersten Reparaturen.',
      'Tipp: Für den Serverraum benötigen Sie Ihre Zugangskarte. Halten Sie sie einfach an den Leser neben der Tür.',
      'Viel Erfolg beim Aufbau Ihres Systemhauses!',
    ],
  },
  {
    id: 'bank',
    from: 'Rheinische Gründerbank <service@rgb-bank.example>',
    subject: 'Ihr Geschäftskonto ist eröffnet',
    day: 1,
    time: '07:52',
    body: [
      'Sehr geehrte Damen und Herren,',
      'Ihr Gründungsdarlehen über 5.000,00 € wurde Ihrem Geschäftskonto gutgeschrieben.',
      'Bitte beachten Sie: Miete (1.200 €), Strom und Hardwareeinkäufe werden künftig von diesem Konto abgebucht. Behalten Sie Ihre Liquidität im Blick.',
      'Mit freundlichen Grüßen\nIhre Rheinische Gründerbank',
    ],
  },
  {
    id: 'customer-bakery',
    from: 'Bäckerei Schmitz <info@baeckerei-schmitz.example>',
    subject: 'Anfrage: Kassen-PC startet nicht mehr',
    day: 1,
    time: '08:03',
    body: [
      'Guten Morgen,',
      'wir haben gehört, dass Sie neu in der Gegend sind. Unser Büro-PC im Hinterzimmer piept beim Einschalten dreimal kurz und zeigt kein Bild. Gestern lief er noch.',
      'Können Sie sich das ansehen? Wir bringen ihn gerne in Ihre Werkstatt.',
      'Viele Grüße\nMaria Schmitz',
    ],
  },
  {
    id: 'it-hint',
    from: 'Systemadministration <admin@nexus.local>',
    subject: 'Ihr Arbeitsplatz ist eingerichtet',
    day: 1,
    time: '08:05',
    body: [
      'Ihr Arbeitsplatz WS-01 ist im Firmennetz 192.168.10.0/24 angemeldet und bezieht seine Adresse per DHCP vom Server SRV-01.',
      'Im Terminal können Sie die Verbindung prüfen, z. B. mit:\n  ipconfig /all\n  ping srv-01\n  nslookup prn-01\n  tracert 8.8.8.8',
      'Eine Übersicht aller Befehle liefert "help".',
    ],
  },
];
