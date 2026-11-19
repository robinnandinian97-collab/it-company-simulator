# Game Design – IT Company Simulator

## 1. Vision

Der Spieler gründet ein IT-Unternehmen und baut es vom Ein-Personen-Betrieb mit 5.000 €
Startkapital zum professionellen **IT-Systemhaus** aus. Das Spiel verbindet:

- Unternehmens- und Wirtschaftssimulation
- 3D-Life-Simulation in der Ego-Perspektive
- PC-Building, Netzwerktechnik, Serveradministration, IT-Support, Cybersecurity
- Projektmanagement
- eine **Lernsimulation für Fachinformatiker/innen für Systemintegration (FISI)**

Leitprinzip: **Lernen durch Tun.** Technische Systeme werden intern mit echten logischen
Zuständen simuliert (IP-Adressen, Subnetze, Kompatibilitätsregeln), nicht nur optisch angedeutet.

## 2. Spielschleife

1. Aufträge/Tickets annehmen (Mail, Ticketsystem, Empfang)
2. Problem vor Ort oder in der Werkstatt analysieren (3D-Interaktion, Terminal, Diagnosewerkzeuge)
3. Lösung umsetzen (Hardware tauschen, konfigurieren, installieren)
4. Belohnung: Geld, Erfahrung (XP), Reputation
5. Investieren: Räume, Ausstattung, Mitarbeiter, neue Abteilungen
6. Größere Kunden und komplexere Projekte freischalten

## 3. Startsituation

- Kleines Bürogebäude mit Empfang, Hauptbüro, PC-Werkstatt, Netzwerk-Labor, Serverraum
- Ein eigener Arbeitsplatz (WS-01) im Firmennetz 192.168.10.0/24
- 5.000 € Startkapital, Reputation 10, Unternehmensstufe 1
- Keine Mitarbeiter, eine erste Kundenanfrage im Posteingang

## 4. Spielwelt

| Raum            | Funktion                                                                |
| --------------- | ----------------------------------------------------------------------- |
| Empfang         | Eingang, Besucherverwaltung, Wartebereich, Kaffeebar                    |
| Hauptbüro       | Eigener Arbeitsplatz (NexOS-PC), freie Mitarbeiterplätze, Drucker, Ziele |
| PC-Werkstatt    | Werkbänke, Hardware, Werkzeug, Ersatzteillager, Altgeräte               |
| Netzwerk-Labor  | Router, Switches, Access Point, Laborschrank, Netzwerkdosen, Konsole    |
| Serverraum      | 19"-Racks, USV, Klimagerät, Monitoring, Zutrittskontrolle               |
| Flur            | Verbindet alle Räume, Glaswand zum Büro, Sichtfenster zum Serverraum    |

Später kaufbar: weitere Büroflächen, Schulungsraum, größeres Rechenzentrum, Außenstandorte.

## 5. Kernsysteme

### 5.1 Steuerung & Interaktion
Ego-Perspektive (WASD, Maus, Shift, Leertaste), Kollisionen, Interaktionsradius ~2,4 m.
Zielt der Spieler auf ein interaktives Objekt, erscheinen Auswahlrahmen und `[E] Aktion`.

### 5.2 Computer-Interface (NexOS)
Simuliertes Betriebssystem mit Fenster-Manager. Apps: Posteingang, Terminal, Firmenübersicht,
Wissensdatenbank, Notizen; später Ticketsystem, Shop, Fernwartung, Server-Konsolen.

### 5.3 PC-Building (Phase 4)
Komponenten: Gehäuse, Mainboard, CPU, Kühler, Wärmeleitpaste, RAM, GPU, Netzteil, SSD, HDD, Lüfter.
Regeln: Sockel-Kompatibilität, RAM-Typ, Netzteil-Leistung inkl. Reserve, Kühlerfreigabe,
Formfaktor, keine doppelten/falsch platzierten Teile. Danach BIOS, OS-Installation, Treiber,
Updates, Funktionstest. Fehlermontage → verständliche Fehlermeldung mit Erklärung.

### 5.4 Netzwerk-Simulation (Phase 6)
Geräte: Router, Switch, Managed Switch, Firewall, Access Point, Server, Client, Netzwerkdrucker, NAS.
Logik: Ethernet-Links, IPv4/Maske/Gateway, DHCP (DORA), DNS, VLAN (802.1Q), Routing-Tabellen,
Firewall-Regeln, Verbindungstests (ping/tracert) auf echten Zuständen.

### 5.5 Serveradministration (Phase 7)
Windows-/Linux-Simulation: Active Directory, Benutzer/Gruppen, DNS, DHCP, Freigaben,
NTFS-Berechtigungen, Gruppenrichtlinien, Virtualisierung, Backups, Monitoring.

### 5.6 IT-Support / Tickets (Phase 5)
Ticket: Nummer, Kunde, Problem, Priorität, Beschreibung, Aufgaben, Belohnung, Schwierigkeit, Status.
Beispiele: PC startet nicht, Netzwerkausfall, DNS-Fehler, Anmeldeproblem, Drucker, Server down.

### 5.7 Unternehmensmanagement (Phase 3 & 8)
Kapital, Einnahmen/Ausgaben (Miete 1.200 €/Monat, Strom, Hardware, Gehälter), Kunden,
Reputation (0–100), Mitarbeiter (Name, Fähigkeiten, Gehalt, Produktivität, Level), Delegation.

### 5.8 Lernsystem
Wissensdatenbank (IPv4/IPv6, Subnetting, OSI, TCP/IP, DNS, DHCP, VLAN, Routing, AD, Windows Server,
Linux, RAID, Virtualisierung, IT-Sicherheit, Hardware, Datenschutz, Dokumentation, Projektmanagement).
Jedes untersuchte Objekt zeigt einen **Wissens-Hinweis**. Bei Aufgaben drei Hilfestufen:
1. kleiner Hinweis, 2. ausführliche Erklärung, 3. Lösungsvorschlag (mit geringerer Belohnung).

### 5.9 Aufträge & Schwierigkeit
| Stufe   | Beispiele                                                           |
| ------- | ------------------------------------------------------------------- |
| Einfach | RAM tauschen, Windows installieren, Drucker verbinden, PC bauen     |
| Mittel  | Netzwerk konfigurieren, Benutzerkonten, Server installieren, DNS    |
| Schwer  | Active Directory, VLANs, Netzwerkplanung, Serverausfall analysieren |
| Experte | Unternehmensnetze, Standortvernetzung, Hochverfügbarkeit, Security  |

Langfristig prozedural generierte Aufträge aus Vorlagen + Zufallsparametern.

### 5.10 Progression
XP → Unternehmensstufe (XP-Bedarf: 100 × Stufe²). Stufen schalten Räume, Kunden, Mitarbeiter
und Auftragsarten frei. Reputation beeinflusst Auftragsvolumen und Preise.

### 5.11 Zeit
1 Sekunde Echtzeit = 1 Spielminute. Tag 1 beginnt Montag 08:00. Zeit läuft beim Spielen,
am Computer und in Panels, nicht im Pausemenü.

### 5.12 Speichern
IndexedDB, automatisches Speichern (alle 2 Minuten und beim Verlassen des Tabs),
manuelles Speichern (Pausemenü, F5), Laden, Neues Spiel, Zurücksetzen mit Sicherheitsabfrage.

## 6. Interface-Design
Dunkles, professionelles Interface (#0b0f14) mit dezenten blauen Akzenten (#3b8cff),
halbtransparente Karten mit Weichzeichner. Das HUD verdeckt die Welt nicht dauerhaft;
Detail-Panels öffnen seitlich. Später: Ingame-Menü mit Dashboard, Aufträgen, Kunden,
Mitarbeitern, Finanzen, Inventar, IT-Labor, Wissensdatenbank, Firmenentwicklung, Einstellungen.

## 7. Entwicklungsphasen
1. Grundgerüst, 3D-Welt, Steuerung, Kamera, Interaktion ✅
2. Büro, Werkstatt, interaktive Gegenstände ✅ (Tragen/Ablegen, Schubladen, Prüfstand, Wareneingang, Sound)
3. Dashboard, Spielmenüs, Unternehmensverwaltung ✅ (Firmenmenü, Wirtschaftssystem, Ausbauten, Kundenkartei)
4. PC-Building ✅ (Montageplatz, 23 Teile, Regeln, POST, BIOS, OS, Treiber, Updates, Test, 3 Hilfestufen)
5. Kundenaufträge & Ticketsystem ✅ (9 Vorlagen, Werkstatt/Fernwartung/PC-Aufträge, SLA, Rechnung, Zufallsgenerator)
6. Netzwerk-Labor & Netzwerksimulation ✅ (Editor, 10 Gerätetypen, L2/VLAN/L3/NAT/Firewall/DHCP/DNS, 8 Übungen, Kundenprojekte)
7. Serveradministration ✅ (Server-Manager: AD, Freigaben/NTFS, GPO, DNS, DHCP, Hyper-V, Backup, Monitoring, Linux-Bash; 10 Übungen, Serveraufträge)
8. Mitarbeiter, Finanzen, Wirtschaft ✅ (Bewerbermarkt, Einstellung/Kündigung, Zufriedenheit, Weiterbildung, Delegation, IT-Betrieb, Wartungsverträge, Kredite, Stundensatz, GuV)
9. Cybersecurity & komplexe Kundenprojekte ✅ (Audit, Schutzmaßnahmen, Vorfallreaktion, Linux-Härtung, 5 Übungen, mehrstufige Projekte mit Abschlägen, echte Vorfälle)
10. Erweiterungen, Grafik, Sound, Optimierung ✅ (Batching, Code-Splitting, Qualitätsstufen, Tag-Nacht, neue Sounds, Statistik & Erfolge, Spieltempo)
