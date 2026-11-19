/**
 * Wissensdatenbank (Lernsystem FISI). Phase 1 enthält die ersten Grundlagen-
 * artikel; weitere Themen folgen mit den jeweiligen Spielsystemen.
 */
export interface KnowledgeArticle {
  id: string;
  title: string;
  category: 'Netzwerk' | 'Hardware' | 'Server' | 'Sicherheit' | 'Grundlagen';
  summary: string;
  sections: { heading: string; text: string }[];
}

export const KNOWLEDGE: KnowledgeArticle[] = [
  {
    id: 'ipv4',
    title: 'IPv4-Adressen & Subnetzmasken',
    category: 'Netzwerk',
    summary: 'Aufbau von IPv4-Adressen, Netz- und Hostanteil, CIDR-Schreibweise.',
    sections: [
      {
        heading: 'Aufbau',
        text: 'Eine IPv4-Adresse besteht aus 32 Bit, geschrieben als vier Dezimalzahlen (Oktette) von 0 bis 255, z. B. 192.168.10.50.',
      },
      {
        heading: 'Subnetzmaske',
        text: 'Die Subnetzmaske legt fest, welcher Teil der Adresse das Netz und welcher den Host bezeichnet. 255.255.255.0 (= /24) bedeutet: die ersten 24 Bit sind Netzanteil. Im Netz 192.168.10.0/24 sind die Adressen .1 bis .254 für Hosts nutzbar; .0 ist die Netzadresse, .255 die Broadcastadresse.',
      },
      {
        heading: 'Gleiches Subnetz?',
        text: 'Zwei Geräte kommunizieren direkt, wenn (IP-A AND Maske) = (IP-B AND Maske). Sonst schicken sie die Pakete an ihr Standardgateway (Router).',
      },
      {
        heading: 'Anzahl Hosts',
        text: 'Nutzbare Hosts = 2^(32 − Präfixlänge) − 2. Beispiel /26: 2^6 − 2 = 62 Hosts.',
      },
    ],
  },
  {
    id: 'osi',
    title: 'OSI-Modell',
    category: 'Grundlagen',
    summary: 'Die sieben Schichten der Netzwerkkommunikation mit Beispielen.',
    sections: [
      { heading: '7 – Anwendung', text: 'Schnittstelle zur Anwendung: HTTP, DNS, SMTP, FTP.' },
      { heading: '6 – Darstellung', text: 'Kodierung, Kompression, Verschlüsselung (z. B. TLS-Anteile).' },
      { heading: '5 – Sitzung', text: 'Auf- und Abbau von Sitzungen zwischen Anwendungen.' },
      { heading: '4 – Transport', text: 'Ende-zu-Ende-Verbindungen mit Ports: TCP (zuverlässig) und UDP (verbindungslos).' },
      { heading: '3 – Vermittlung', text: 'Logische Adressierung und Routing: IP, ICMP. Gerät: Router.' },
      { heading: '2 – Sicherung', text: 'MAC-Adressen, Frames, VLANs (802.1Q). Gerät: Switch.' },
      { heading: '1 – Bitübertragung', text: 'Kabel, Stecker, Signale: Ethernet-Kupfer, Glasfaser, Funk. Gerät: Hub, Repeater.' },
      { heading: 'Merksatz', text: 'Von unten: „Please Do Not Throw Salami Pizza Away“ – Physical, Data Link, Network, Transport, Session, Presentation, Application.' },
    ],
  },
  {
    id: 'dhcp',
    title: 'DHCP – automatische Adressvergabe',
    category: 'Netzwerk',
    summary: 'Wie Clients ihre IP-Konfiguration erhalten (DORA-Prozess).',
    sections: [
      { heading: 'Zweck', text: 'DHCP verteilt IP-Adresse, Subnetzmaske, Standardgateway und DNS-Server automatisch an Clients.' },
      {
        heading: 'DORA',
        text: 'Discover (Client sucht per Broadcast einen Server) → Offer (Server bietet eine Adresse an) → Request (Client fordert sie an) → Acknowledge (Server bestätigt die Lease).',
      },
      { heading: 'Lease', text: 'Adressen werden nur für eine bestimmte Zeit vergeben und müssen verlängert werden. Nach 50 % der Lease-Zeit versucht der Client die Verlängerung.' },
      { heading: 'Fehlerbild APIPA', text: 'Erreicht ein Windows-Client keinen DHCP-Server, vergibt er sich selbst eine Adresse aus 169.254.0.0/16. Das ist ein typischer Hinweis auf ein DHCP- oder Kabelproblem.' },
    ],
  },
  {
    id: 'dns',
    title: 'DNS – Namensauflösung',
    category: 'Netzwerk',
    summary: 'Wie Namen wie srv-01.nexus.local in IP-Adressen übersetzt werden.',
    sections: [
      { heading: 'Zweck', text: 'DNS übersetzt Hostnamen in IP-Adressen (A-Record für IPv4, AAAA für IPv6) und umgekehrt (PTR).' },
      { heading: 'Wichtige Records', text: 'A, AAAA, CNAME (Alias), MX (Mailserver), PTR (Reverse Lookup), SRV (Dienste, z. B. für Active Directory).' },
      { heading: 'Diagnose', text: 'Mit "nslookup name" prüfen Sie, welcher DNS-Server antwortet und welche Adresse geliefert wird. Klappt "ping 192.168.10.10", aber nicht "ping srv-01", liegt das Problem meist bei DNS.' },
    ],
  },
  {
    id: 'ram',
    title: 'Arbeitsspeicher (RAM)',
    category: 'Hardware',
    summary: 'DDR-Generationen, Kompatibilität und typische Fehlerbilder.',
    sections: [
      { heading: 'Generationen', text: 'DDR4 und DDR5 sind mechanisch und elektrisch inkompatibel – die Kerbe sitzt an einer anderen Stelle. Das Mainboard bestimmt, welcher Typ passt.' },
      { heading: 'Dual-Channel', text: 'Zwei gleiche Module in den vom Handbuch empfohlenen Slots (meist A2 und B2) verdoppeln die Speicherbandbreite.' },
      { heading: 'Fehlerbilder', text: 'Piepcodes beim Start, kein Bild oder zufällige Abstürze deuten auf RAM-Probleme hin. Erste Schritte: Module neu stecken, einzeln testen, Speichertest (z. B. MemTest86) durchführen.' },
    ],
  },
  {
    id: 'subnetting',
    title: 'Subnetting in der Praxis',
    category: 'Netzwerk',
    summary: 'Ein Netz schrittweise in gleich große Teilnetze zerlegen.',
    sections: [
      { heading: 'Aufgabe', text: 'Das Netz 192.168.50.0/24 soll in 4 gleich große Teilnetze aufgeteilt werden.' },
      { heading: '1. Benötigte Bits', text: 'Für 4 Netze braucht man 2 zusätzliche Netzbits (2² = 4). Neue Präfixlänge: /24 + 2 = /26, Maske 255.255.255.192.' },
      { heading: '2. Blockgröße', text: 'Blockgröße = 256 − 192 = 64. Die Netze beginnen also bei .0, .64, .128 und .192.' },
      { heading: '3. Ergebnis', text: '192.168.50.0/26 (Hosts .1–.62, Broadcast .63) · 192.168.50.64/26 (.65–.126, BC .127) · 192.168.50.128/26 (.129–.190, BC .191) · 192.168.50.192/26 (.193–.254, BC .255).' },
      { heading: 'Merkhilfe', text: 'Erste Hostadresse = Netzadresse + 1, letzte Hostadresse = Broadcast − 1. Das Standardgateway ist meist die erste oder letzte Hostadresse.' },
    ],
  },
  {
    id: 'raid',
    title: 'RAID-Level',
    category: 'Server',
    summary: 'Ausfallsicherheit und Leistung durch Festplattenverbünde.',
    sections: [
      { heading: 'RAID 0 (Striping)', text: 'Daten werden auf mindestens 2 Platten verteilt. Schnell, aber keine Ausfallsicherheit – fällt eine Platte aus, sind alle Daten verloren. Kapazität: n × Plattengröße.' },
      { heading: 'RAID 1 (Mirroring)', text: 'Zwei Platten mit identischem Inhalt. Eine Platte darf ausfallen. Kapazität: 50 %.' },
      { heading: 'RAID 5', text: 'Mindestens 3 Platten, Paritätsinformationen verteilt. Eine Platte darf ausfallen. Kapazität: (n − 1) × Plattengröße.' },
      { heading: 'RAID 6', text: 'Mindestens 4 Platten, doppelte Parität. Zwei Platten dürfen ausfallen. Kapazität: (n − 2) × Plattengröße. Beispiel NAS-01: 12 × 4 TB = 40 TB nutzbar.' },
      { heading: 'RAID 10', text: 'Kombination aus Spiegelung und Striping, mindestens 4 Platten. Schnell und ausfallsicher, Kapazität 50 %.' },
      { heading: 'Wichtig', text: 'RAID ersetzt kein Backup! Versehentlich gelöschte oder verschlüsselte Dateien (Ransomware) sind auf allen Platten gleichzeitig betroffen. Faustregel: 3-2-1-Backup (3 Kopien, 2 Medien, 1 außer Haus).' },
    ],
  },
  {
    id: 'dsgvo',
    title: 'Datenschutz: TOMs nach DSGVO',
    category: 'Sicherheit',
    summary: 'Technische und organisatorische Maßnahmen zum Schutz personenbezogener Daten.',
    sections: [
      { heading: 'Grundlage', text: 'Art. 32 DSGVO verlangt geeignete technische und organisatorische Maßnahmen (TOMs), um ein dem Risiko angemessenes Schutzniveau zu gewährleisten.' },
      { heading: 'Schutzziele', text: 'Vertraulichkeit (nur Berechtigte sehen Daten), Integrität (Daten sind unverändert und korrekt), Verfügbarkeit (Daten sind bei Bedarf nutzbar) – dazu Belastbarkeit der Systeme.' },
      { heading: 'Beispiele', text: 'Zutrittskontrolle (Kartenleser am Serverraum), Zugangskontrolle (Passwörter, MFA), Zugriffskontrolle (Berechtigungskonzept), Weitergabekontrolle (Verschlüsselung), Verfügbarkeitskontrolle (USV, Backup).' },
      { heading: 'Auftragsverarbeitung', text: 'Betreut ein IT-Dienstleister Systeme mit personenbezogenen Daten, ist ein Auftragsverarbeitungsvertrag (AVV) nach Art. 28 DSGVO nötig.' },
    ],
  },
  {
    id: 'incident',
    title: 'Incident Response – Sicherheitsvorfälle bewältigen',
    category: 'Sicherheit',
    summary: 'Phasen der Vorfallbehandlung, typische Angriffe und Meldepflichten.',
    sections: [
      { heading: 'Phasen', text: 'Vorbereiten (Notfallplan, Kontakte, Backups) → Erkennen und Analysieren (Ereignisprotokolle, EDR, Hinweise von Mitarbeitern) → Eindämmen (Geräte isolieren, Konten sperren, Sitzungen widerrufen) → Beseitigen (Schadsoftware, Persistenz, Lücke schließen) → Wiederherstellen (aus sauberen Sicherungen) → Nachbereiten (Lessons Learned, Maßnahmen).' },
      { heading: 'Typische Angriffe', text: 'Phishing (Zugangsdaten abgreifen), Brute Force auf offene Dienste wie RDP oder SSH, Ransomware (Verschlüsselung + Erpressung), Krypto-Miner auf Servern. Häufigster Einstieg: Mensch und ungepatchte, offen erreichbare Systeme.' },
      { heading: 'Isolieren statt ausschalten', text: 'Ein infiziertes Gerät wird vom Netz getrennt, aber nicht sofort ausgeschaltet – im Arbeitsspeicher liegen Spuren für die Forensik. Erst nach der Analyse wird es neu aufgesetzt.' },
      { heading: 'Meldepflichten', text: 'Sind personenbezogene Daten betroffen: Meldung an die Datenschutzaufsicht binnen 72 Stunden (Art. 33 DSGVO), bei hohem Risiko auch an die Betroffenen (Art. 34). Strafanzeige über die Zentrale Ansprechstelle Cybercrime (ZAC) der Polizei. Lösegeld wird nicht gezahlt.' },
    ],
  },
  {
    id: 'haertung',
    title: 'Systemhärtung & Grundschutz',
    category: 'Sicherheit',
    summary: 'Die wirksamsten Maßnahmen für kleine Unternehmen – priorisiert.',
    sections: [
      { heading: 'Die großen Hebel', text: '1. Keine offenen Fernzugänge (RDP/SMB nie direkt ins Internet, VPN mit MFA). 2. Updates zeitnah, kritische sofort. 3. MFA für alle Fernzugriffe und Cloud-Dienste. 4. Backups nach 3-2-1 mit Offline-/Offsite-Kopie und getesteter Wiederherstellung. 5. Endpoint-Schutz. 6. Geschulte Mitarbeiter.' },
      { heading: 'Konten', text: 'Kennwörter ab 12 Zeichen, Kontosperrung nach wenigen Fehlversuchen, wenige Administratoren, getrennte Admin-Konten für Verwaltungsaufgaben (Prinzip der minimalen Rechte).' },
      { heading: 'Linux-Server', text: 'SSH: PermitRootLogin no, besser nur Schlüssel (PasswordAuthentication no), fail2ban gegen Passwort-Raten, Host-Firewall (ufw) mit nur benötigten Ports, regelmäßig apt upgrade. Änderungen an sshd_config wirken erst nach systemctl restart ssh.' },
      { heading: 'Standards', text: 'BSI IT-Grundschutz, DIN SPEC 27076 (CyberRisikoCheck für KMU), CIS Benchmarks und ISO/IEC 27001 helfen, Maßnahmen systematisch umzusetzen und nachzuweisen.' },
    ],
  },
];
