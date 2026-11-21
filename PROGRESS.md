# Fortschritt

_Stand: 19.11.2026 · Version 1.8 · alle 10 Phasen abgeschlossen + Großhandel + Empfang (Kalender, Besucher) + Geräteannahme + Geheimer Keller (Phase 14) + Grafik-Upgrade + Unternehmensausbau (Phase 13A) + Außendienst (Phase 13B) + Charaktersystem_

## ✅ Was bereits funktioniert

### Charaktersystem – Figurenbaukasten, Rollen, Animationen, Anpassung (neu)
- **Stil „realistisch, stilisiert, lebendig“:** weiche, stilisierte Figuren mit großem Kopf und Canvas-Gesicht
  (große Augen, Brauen, Mund, Wangen, Varianten mit Sommersprossen/Muttermal/Grübchen/Narbe, Falten bei Älteren).
  Ersetzt die bisherigen Box-Figuren (`props/people.ts` entfernt) bei Mitarbeitern, Besuchern und Ansprechpartnern.
- **Baukasten:** Statur (maskulin/feminin), 4 Körperformen, 3 Altersstufen, Größe, 8 Hauttöne, 6 Gesichter,
  4 Augenfarben, 9 Frisuren, 5 Bärte, 14 Oberteile (Hoodie, T-Shirt, Polo, Hemd, Bluse, Anzug, Arbeitsjacke,
  Warnweste, Mantel, Uniform, Strickjacke, Collegejacke, Trainingsjacke, bauchfreies Top), 6 Hosen/Rock, 3 Schuhe,
  Brillen (rund/eckig/Sonnenbrille), Cap/Mütze/Hut/Schutzhelm/Dienstmütze/Kapuze, Headset/Kopfhörer, Kette,
  Werkzeug-/Umhänge-/Aktentasche, Rucksack, Handtasche, Firmenlogo.
- **Rollen nach Konzept:** Spieler/CEO (Hoodie, Jeans, Sneaker), IT (Polo, oft Brille, Headset), Support
  (Firmenpolo, Headset), Techniker (Arbeitsjacke, Cargo, Stiefel, Werkzeugtasche), Azubi, Kunden verschiedener
  Altersgruppen, Geschäftsmann, Angestellte, VIP-Kunde (Großauftrag), wütender Kunde (Eilfall), Rentner/in,
  Passant/in, Streetwear, Jugendlicher, Bauarbeiter, Lieferant, Lagerarbeiter, Polizist, Obdachloser, Jogger.
- **Animationen:** Stehen, Gehen, Rennen, Sitzen (Bürostuhl, Sofa, Boden), am Computer tippen, sprechen,
  telefonieren, aufs Handy schauen, tragen, abstellen, aufheben, jubeln, Daumen hoch, nachdenken, wütend, müde
  (strecken/gähnen), winken, Kaffee trinken – mit weichen Übergängen, Blinzeln, Mundbewegung und Kopfdrehung zum
  Spieler. **Ausdrücke:** neutral, glücklich, wütend, müde, überrascht.
- **Mitarbeiter:** sitzen am Platz, tippen, telefonieren (Support häufiger), denken nach, strecken sich bei
  schlechter Laune, ärgern sich bei sehr niedriger Zufriedenheit, jubeln bei erledigten Tickets, schauen und sprechen
  beim Gespräch; auf Weiterbildung ist der Platz leer.
- **Besucher:** Rolle aus Anliegen/Besonderheit, Statur aus dem Namen des Ansprechpartners; gehen, winken an der
  Tür, sitzen im Wartebereich auf dem Sofa (Handy, bei wenig Geduld müde), sprechen im Gespräch, Gerät tragen und auf
  der Theke abstellen bzw. bei Abholung aufnehmen, Daumen hoch bei Annahme/Termin, wütend bei Abweisung.
- **Stadtleben:** Passanten auf dem Gehweg hinter der Vorplatzhecke und am Parkplatz (3–9 je nach Sichtweite):
  Spaziergänger mit Telefonat-/Handy-Pausen, Gespräche bei Begegnungen, Polizist auf Streife, Joggerin, Lieferant
  mit Paket, Obdachloser mit Kaffeebecher; warten, wenn der Spieler im Weg steht.
- **Charakteranpassung** (Pausemenü → „Charakter anpassen“): alle Optionen mit drehbarer 3D-Vorschau,
  Animationen und Ausdrücken zum Ausprobieren, „Zufällig“/„Standard“. Business-Kleidung wird freigeschaltet
  (Hemd/Bluse ab Stufe 3, Mantel/Hut ab 4, Anzug/Aktentasche ab 5). Gespeichert im Spielstand (`avatar`);
  ältere Spielstände erhalten den Standard-Avatar.
- **Leistung:** je Figur 12 Meshes mit einem gemeinsamen Vertex-Color-Material (+ Gesichtstextur); Büro-Ansicht mit
  vier Mitarbeitern 898 statt 944 Draw Calls.

### Getestet (Charaktersystem)
- Typprüfung fehlerfrei; alle 13 Testdateien grün (97 Tests), davon 14 neue in `tests/characters.test.ts`
  (Aussehen prüfen/ergänzen, Freischaltung, Speichern/Laden inkl. alter und beschädigter Stände, Rollen
  reproduzierbar und konzepttreu, Mitarbeiter-/Besucherzuordnung, Posen: Füße am Boden beim Sitzen, Gangzyklus,
  Tippen über dem Tisch, Abstellen, Überblenden; Verhalten nach Rolle/Stimmung, Besuchermiene, Passantenanzahl).
- Im Browser geprüft: Büro, Empfang (VIP), Wartebereich, Geräteannahme, Vorplatz/Parkplatz, Editor (Vorschau,
  gesperrter Anzug). Vorher/Nachher-Bilder: `docs/screenshots/charaktere/`.

### Phase 13B – Außendienst mit Firmenfahrzeugen und Kundenstandorten (neu, Version 1.8)
- **Fuhrpark** (Firmenmenü → Firmenentwicklung): Kleiner Servicewagen (ab Stufe 2), Transporter (ab 3),
  IT-Service-Transporter mit eingebautem Werkzeug (ab 4) – Kaufpreis, Monatskosten, Kosten je km, Stauraum.
  Zwei Stellplätze auf dem neuen **Firmenparkplatz** östlich des Vorplatzes (Zugang durch die Heckenlücke).
- **Werkzeug und Material:** Werkzeugkoffer, Kabeltester, Konsolenkabel, Service-Notebook und Patchkabel im
  Großhandel; am Fahrzeug (F) aus dem Firmenlager einladen bzw. zurückladen, mit Checkliste je Auftrag (✓/✕).
- **Fahren:** Einsteigen (E), einfache Fahrsteuerung (W/S, A/D, Maus) mit Kollision gegen Gebäude, Hecken und
  Fahrzeuge, Aussteigen auf der freien Seite. **Fahrtziel (M):** Firma oder Kunden mit Außendienstauftrag –
  Entfernung, Fahrzeit (läuft über die Spielzeit), Kosten (gebucht) und fehlendes Material.
- **Außendienstaufträge** im bestehenden Ticketsystem (Art „Außendienst“): Netzwerkstörung, Router-/Switch-
  konfiguration, WLAN-Probleme, Serverprobleme, Druckerinstallation, PC-Arbeitsplatz einrichten,
  Hardwareaustausch, Vor-Ort-Fehlerdiagnose – je mit Kunde, Standort, Fehlerbeschreibung, Priorität, Zeitaufwand,
  Werkzeug, Material und Vergütung. Nur mit Firmenfahrzeug.
- **Kundenstandorte:** vier 3D-Bereiche (Büro, Ladengeschäft, Lagerhalle, Firmensitz mit Serverraum) mit
  Parkplatz, Firmenschild, Ansprechpartner und Stationen. Netzwerkschrank/Access Point öffnen das **Netzwerk-Labor**,
  der Server den **Server-Manager** mit dem Kundensystem; PC und Drucker werden mit den **Prüfschritten der
  Geräteannahme** diagnostiziert und mit Teilen aus dem Fahrzeug repariert. Außendienstprojekte lassen sich nur
  vor Ort bearbeiten.
- **Abschluss beim Kunden:** Servicebericht mit Diagnose, durchgeführten Arbeiten (Protokoll), Material und
  Arbeitszeit vor Ort; der Ansprechpartner bestätigt, danach Rechnung über den normalen Ticketabschluss
  (Buchung, Reputation, Zufriedenheit). Fahrzeuge, Ladung, Standort und Einsatzstand werden gespeichert.

### Getestet (Phase 13B)
- `npm test`: 61/61 bestanden, davon 7 neue (Fahrzeugkauf und Kosten, Beladen/Entladen und Stauraum,
  Außendienstvorlagen nur mit Fahrzeug, Fahrt mit Zeit/Kosten/Ankunft, Gerätereparatur vor Ort inkl. fehlendem
  Teil und Abrechnung, Netzwerkauftrag mit Projektsperre am Firmensitz und Materialverbrauch, Speichern/Laden)
- Isolierter Testserver: Servicewagen gekauft; vom Empfang durch die Eingangstür und die Heckenlücke auf den
  Parkplatz, Begrenzungen halten; einsteigen, fahren, am Parkplatzende gestoppt, rückwärts lenken; Fahrtziel →
  Kanzlei Becker (6 km, 17 Min., 1,68 €), Standort sichtbar, Schild und Ansprechpartner; Arbeitsplatz-PC:
  Prüfschritte, Diagnose „Netzteil“, Tausch mit Teil aus dem Fahrzeug; Abschlussbericht bestätigt → 265 € gebucht,
  Ursache richtig, Arbeitszeit 45 Min.; Netzwerkschrank: Meldung bei fehlendem Werkzeug, mit Werkzeug öffnet das
  Netzwerk-Labor im Kundenprojekt; Rückfahrt → Fahrzeug auf seinem Stellplatz, Kundenprojekt in der Firma gesperrt;
  keine Konsolenfehler; Typprüfung und Build fehlerfrei

### Phase 13A – Unternehmensausbau (neu, Version 1.7)
- **Anbau Ost:** neuer Gebäudeflügel östlich des Bestands (Flur + sechs Räume), verbunden über den Flur, den
  Serverraum und die PC-Werkstatt. Räume: Werkstatt 2, Hardwarelager, Mitarbeiterbüro, Serverraum 2,
  Besprechungsraum, Schulungsraum. Dazu die **Empfangslounge** (größerer Wartebereich im Empfang).
- **Freischaltung** nach Unternehmensstufe, Reputation und Kapital; Anmieten im Firmenmenü → Firmenentwicklung →
  Gebäudeausbau. Kosten: Umbau (einmalig), Miete und Wartung (monatlich), Strom (täglich) – alles in der
  bestehenden Buchhaltung.
- **Einrichtung physisch aufstellen:** Gekaufte Möbel/IT kommen als Kiste in den Anbauflur; tragen, auf einem
  markierten Stellplatz mit E aufstellen. Lagerregale, Arbeitsplätze, Serverracks, Schulungsplätze, Konferenztisch,
  Reparatur-Werkbank mit zweitem Montageplatz.
- **Nutzen:** mehr Mitarbeiterplätze (Hauptbüro 4 + bis zu 4 im Mitarbeiterbüro), Lagerkapazität 160 + 60 je Regal
  (der Großhandel prüft sie), +2 Wartungsverträge je Rack, zwei Reparaturen/PC-Bauten gleichzeitig, günstigere und
  kürzere Weiterbildungen, +10 % auf Projekte mit Konferenztisch, Besucher warten in der Lounge länger und kommen öfter.
- **Größere Kunden:** Rhein-Logistik GmbH (ab Stufe 3) und Gesundheitszentrum Köln-Süd (ab Stufe 4), Vergütung ×1,5.
- Gespeichert werden angemietete Räume, Einrichtung, Kisten mit Position und der Bau am zweiten Montageplatz.

### Getestet (Phase 13A)
- `npm test`: 54/54 bestanden, davon 8 Ausbau-Tests (Voraussetzungen und Buchung, Monats-/Stromkosten, Kisten und
  Stellplätze, Arbeitsplätze/Lager/Verträge/Schulung, Lagergrenze im Großhandel, zwei Montageplätze, Großkunden und
  Besprechungsraum, Speichern/Laden und alte Spielstände)
- Isolierter Testserver: verriegelter Durchgang hält den Spieler auf; nach Anmieten über das Firmenmenü durch die Tür
  bis zur Ostwand; alle sieben Türen (Flur, Serverraum, Werkstatt, fünf Raumtüren) begehbar, Wände stoppen korrekt;
  vier Kisten getragen und aufgestellt (Lagerregal, Arbeitsplatz, Werkbank, Serverrack); Montageplatz 2: zwei
  PC-Bauten gleichzeitig; Lounge im Empfang; Speichern (F5) → Neuladen: Räume, aufgestelltes Regal und eine
  abgestellte Kiste an derselben Stelle; Draw Calls: Anbau 190–310, Werkstatt unverändert 169 (Anbau ausgeblendet);
  keine Konsolenfehler
- Behoben beim Test: eine Pflanze am Flurende stand im neuen Durchgang (an die Seite gerückt); der Anbau wurde
  anfangs auch hinter Wänden gezeichnet (+400 Draw Calls) – jetzt nur in seiner Nähe

### Grafik-Upgrade (neu, Version 1.6)
Vorher/Nachher-Bilder: `docs/screenshots/vorher-*.png` und `nachher-*.png` (gleiche Blickpunkte, 1280 × 720,
Voreinstellung „Hoch“).
- **Renderer & Nachbearbeitung:** HDR-Zwischenbild mit MSAA ×4, Leuchten heller Flächen (Bloom: LED-Panels, LEDs,
  Neon, Bildschirme), Umgebungsverdeckung (GTAO, halbe oder volle Auflösung), Tone-Mapping + sRGB im Ausgabeschritt.
  Glas, unbeleuchtete Flächen und Kleinteile werden im AO-Normalen-Durchgang ausgelassen (spart Draw Calls).
- **Licht & Schatten:** Kalibriert auf mehr Kontrast (Umgebungsreflexion stark reduziert – sie hatte alle Flächen
  gleichmäßig aufgehellt), wärmeres Hauptlicht, kühles/warmes Füll-Licht; die Schattenkarte folgt dem Spieler (auf
  Texel gerastert, kein Flimmern) und deckt so auch den Anbau ab; weicher PCF-Filter, Normal-Bias gegen Schattenakne.
- **PBR-Materialien & Texturen:** Alle Oberflächen prozedural neu (Parkett mit Maserung/Ästen/Fasen, Teppichfliesen mit
  Schlingenstruktur, Epoxid mit Einstreuung/Kratzern/Dehnfugen, Doppelboden mit Kantenschutz, Mineralfaserdecke,
  Raufaser, Eichenfurnier, Polsterstoff, gebürstetes Metall, Kunststoffnarbung). Ab Texturqualität „Hoch“ erhalten sie
  aus der Farbtextur abgeleitete **Normal- und Rauheitskarten** (Fugen, Maserung, Gebrauchsspuren). Wände haben
  maßstäbliche Texturkoordinaten (Putz unverzerrt).
- **Räume:** Doppelsteckdosen auf allen Innenwänden, Lichtschalter neben Türen, LED-Panels mit Rahmen, Rauchmelder
  (blinkende LED) und Lüftungsauslässe in jedem Raum, Downlights mit Reflektor, Kabelkanal in der Werkstatt,
  Holzlamellen-Akzentwand mit warmer LED-Leiste hinter dem Empfangslogo; Keller-Stimmung unverändert (drei Lichter).
- **IT-Hardware:** PC-Tower mit Mesh-Front, Front-I/O, Glasseite und sichtbarem Innenleben (Mainboard, Grafikkarte,
  RAM mit Lichtleiste, Turmkühler) und **drehenden RGB-Lüftern**; Monitore mit schmalem Rahmen, Standfuß und
  Betriebs-LED; Tastatur mit Beschriftung; Laptop mit Touchpad/Scharnier; Smartphones und Notizblöcke an den
  Arbeitsplätzen; Drucker mit Kassetten und Ausgabefach; Router mit Ports/Lüftungsschlitzen; Switch-, Patchpanel- und
  Serverfronten in hoher Auflösung (RJ45 mit Rastnase, SFP+, Hot-Swap-Schächte, Wabengitter, Seriennummern) mit
  passgenauen blinkenden LEDs; Racks mit Patchkabeln Port → Port, Steckdosenleiste, Kabelbündeln und Dachgitter;
  Werkstatt-Bauteile (Mainboard mit Sockelhebel/VRM-Lamellen/M.2, Grafikkarte mit Kühlrippen und Goldkontakten,
  RAM mit Chips, M.2-/SATA-SSD, Netzteil). Das PC-Montagemodell zeigt drehende Gehäuse-, CPU- und GPU-Lüfter.
- **Animationen:** Lüfter (1 Draw Call je Lüfter, nur in Spielernähe), Festplatten-/Port-LEDs mit unregelmäßigem
  Flackern und Herzschlag, RGB-Farbverlauf, laufende Bildschirminhalte (Monitoring-Kurven, Terminal-Cursor,
  scrollender Editor, Diagnosewerte); Mitarbeiter tippen, atmen, denken nach und schauen den Spieler an; Besucher
  wippen beim Gehen, atmen und wiegen die Arme. Interaktive Objekte werden mit dezenten, pulsierenden Eckwinkeln
  hervorgehoben.
- **Grafikmenü** (Einstellungen → Grafik): Voreinstellungen Niedrig/Mittel/Hoch/Ultra/Benutzerdefiniert und
  Einzeloptionen Schattenqualität, Texturqualität, Sichtweite, Beleuchtung, Effekte, Render-Auflösung. Ältere
  Einstellungen (Qualität + Schatten an/aus) werden übernommen. Beim ersten Start wird die Voreinstellung nach der
  Grafikkarte gewählt (Software-Renderer/Mobil → Niedrig, integrierte GPU → Mittel, sonst Hoch). Die Leistungsanzeige
  zeigt zusätzlich Bildzeit, aktive Effekte, Schattenkartengröße, Raumlichter und Auflösungsfaktor.
- **Startzeit:** Weltaufbau 1,7 s (vorher 2,8 s): Detailkarten werden nach dem Aufbau in Portionen ≤ 12 ms berechnet,
  Normalkarten je Quelltextur geteilt, Rauschen per Canvas-Überblendung.

### Getestet (Grafik-Upgrade)
- Typecheck, Produktions-Build und alle 54 Logiktests grün (neu: `tests/graphics.test.ts` – Voreinstellungen,
  Migration alter Einstellungen, ungültige Werte, Profilwerte je Stufe, GPU-Empfehlung)
- Gemessen (1280 × 720, Empfang/Flur, inkl. Schattendurchgang): Niedrig ≈ 680–760 Draw Calls, Mittel ≈ 920–1000,
  Hoch/Ultra ≈ 1700–1900 (Umgebungsverdeckung rendert Normalen in einem zweiten Durchgang). Bildzeit im
  Testsystem: Niedrig ≈ 11–16 ms, Mittel ≈ 16–25 ms, Hoch ≈ 24–40 ms (Messung in einem Hintergrund-Tab, daher
  nur als Richtwert).
- Grafikmenü: Voreinstellung setzt alle Optionen, Einzeländerung → „Benutzerdefiniert“, Werte werden gespeichert
- Spielfunktionen nach dem Umbau: Gegenstand aufheben und auf der Werkbank ablegen (Spielstand-Position), Schiebetür
  öffnet und Spieler läuft hindurch, PC-Montage, Netzwerk-Labor, Server-Manager, Firmenmenü, Kellerrechner öffnen,
  Keller dimmt Sonne/Umgebung, 28 Lüfter vorhanden und drehen in Spielernähe; keine Konsolenfehler

### Phase 14 – Geheimer Keller und fiktive Untergrundwirtschaft (neu, Version 1.5)
Rein fiktive Spielmechanik: Währung NexCoin (NXC), Händler, Ziel-Wallets und Sicherheitsmechaniken existieren nur
im Spiel – keine Anbindung an echte Netze, Wallets oder Kryptowährungen.
- **Freischaltung:** ab Unternehmensstufe 10 im Firmenmenü → Firmenentwicklung kaufbar (60.000 €). Danach öffnet
  sich die Kellertür am westlichen Flurende (vorher verschlossener „Abstellraum“); Treppe hinunter und wieder hinauf.
- **Ausstattung (physisch, mit E nutzbar):** Kellerrechner mit 2–6 Monitoren je Ausbaustufe, elektronische
  Arbeitsbank, Lagerregale mit sichtbarem Füllstand, Router mit Netzstatus, Hardware-Wallet mit Live-Anzeige,
  Alarmleuchte bei Ermittlungen, eigene Beleuchtung.
- **Schattenmarkt** (Oberfläche am Kellerrechner): Marktplatz mit täglich wechselnden Angeboten (Desktop-PCs,
  Notebooks, Smartphones, CPUs, GPUs, RAM, SSDs/HDDs, Router/Switches, Spezialhardware), Zuständen, Qualitätsstufen
  C–S, Seltenheit, begrenztem Bestand, Händlerbewertung; ein Teil ist als gestohlen gekennzeichnet, manche Angebote
  sind Betrug. Bestellung mit Lieferzeit, Lieferung als tragbares Paket an den Treppenfuß, Auspacken an Bank/Regal.
- **Arbeitsbank:** untersuchen (echter Zustand und Mängel), PCs zerlegen, Teile aus- und einbauen (Katalogteile,
  Sockel-/Speichertyp-Prüfung), Mängel beheben (Display/Akku mit Ersatzteil), aufbereiten, Smartphones zurücksetzen,
  Wert ermitteln, verkaufen (Marktplatz gegen NXC oder legal über die Firma). Unauffällige Bauteile lassen sich ins
  Firmenlager übernehmen und umgekehrt in den Keller holen.
- **Zugriffs-Minispiel:** fiktive Ziel-Wallets mit Guthaben, Sicherheitsstufe, Firewall, Verschlüsselung und
  Erkennungswahrscheinlichkeit; Stufen: Barrieren (Ressourcen/Entscheidungen), Mustererkennung, Zeitfenster,
  Code knacken. Spur steigt mit Zeit und Fehlern – bei 100 % entdeckt.
- **Risiken:** Ermittlungsdruck steigt mit Häufigkeit und Schwierigkeit; Ermittlungen, Razzia (Beschlagnahme heißer
  Ware und eines Teils des Wallets, Geldstrafe, Schließung für mehrere Tage, Reputationsverlust, Bescheid-Mail),
  Zufallsereignisse (Tipp aus der Szene, Händler aufgeflogen, Kurier verspätet, volles Ziel-Wallet).
- **Wirtschaft:** Wallet mit Tageskurs und Gebühren über das Firmenkonto, Buchungskategorie „Keller“, Strom und
  Monatskosten in der Abrechnung, lückenloses Kellerprotokoll und Bilanz (Gewinne/Verluste).
- **Ausbau:** Rechner, Monitore, Arbeitsbank, Lager, Analysewerkzeuge, Abschirmung (höhere Stufen schalten
  schwierigere Ziele frei); Spezialhardware im Kellerrechner (FPGA, Tarn-Netzwerkkarte …).
- **Bugfix nebenbei:** Miete und Wartung des Anbaus wurden bisher nur prognostiziert, nicht im Monatsabschluss
  gebucht – jetzt schon.

### Getestet (Version 1.5)
- 48/48 Tests bestanden, davon 9 neue Keller-Tests (Freischaltung, Wallet, Marktplatz → Paket → Lager, Verkauf und
  Firmenlager, Arbeitsbank, Minispiel-Logik, Razzia/Risiko, Kosten, Speichern/Laden inkl. alter Spielstände)
- Im Browser durchgespielt: Kauf, Kellertür, Einzahlen, Bestellen, Paket tragen und an der Bank auspacken,
  Untersuchen, kompletter Zugriff (101,87 NXC), Razzia mit Begleitung aus dem Keller und versiegelter Tür,
  Speichern/Laden. Keine Konsolenfehler; Typprüfung und Produktions-Build fehlerfrei
- Leistung: im Keller 48–163 Draw Calls (Gebäude wird dort ausgeblendet), Oberfläche als eigener Chunk (37 kB)

### Bugfix: Ansicht sprang beim Scrollen nach oben (Version 1.4.1)
- **Ursache:** Die Oberflächen zeichnen bei Spielaktualisierungen (Uhrzeit, Geld, Ticketstatus …) und nach jeder
  Aktion ihren Inhalt komplett neu. Dabei wurden auch die inneren Scrollbereiche neu erzeugt – ein neues Element
  beginnt immer oben. Gesichert war bisher nur der äußere Container (Firmenmenü, Server-Manager). Betroffen waren
  u. a. Ticketliste/-detail (Firmenmenü und NexOS, dort alle 5 Spielminuten), Seitenleisten von Netzwerk-Labor und
  Server-Manager, NexOS-Posteingang bei neuer Mail und Panels, die sich nach einer Aktion aktualisieren
  (z. B. Gerätekarte). Kein `scrollTo`/`scrollIntoView` und keine doppelten Event-Listener beteiligt.
- **Behebung:** zentrale Funktion `keepScroll()` (`ui/dom.ts`), die vor dem Neuaufbau alle Scrollpositionen merkt und
  auf die neuen Elemente überträgt; eingesetzt im Firmenmenü (inkl. Großhandel, Aufträge, Kunden …), in den
  NexOS-Apps (Tickets, Posteingang, Firmenübersicht, Serververwaltung), im Server-Manager, in der PC-Montage, im
  Netzwerk-Labor und im Info-Panel. Bewusste Wechsel (anderer Bereich, anderes Modul, anderes Ticket, anderer
  Reiter, neues Panel) beginnen weiterhin oben.
- **Getestet** (isolierter Testserver, Scrollposition vor/nach dem Neuaufbau): Firmenmenü-Aufträge Liste 200 px
  nach Live-Update und nach Ticketauswahl erhalten (vorher 0), neues Ticket-Detail oben, Bereichswechsel oben,
  Großhandel 400 px nach Live-Update; NexOS-Tickets 150 px nach 6 Spielminuten (Liste neu erzeugt, Position
  erhalten), Posteingang 150 px nach neuer Mail und nach Öffnen einer Mail, Firmenübersicht über 5 Spielminuten;
  Server-Manager 250 px bei Aktion im selben Modul, Modulwechsel oben; PC-Montage-Seitenleiste 220 px nach
  „Einbauen“; Netzwerk-Labor 120 px, anderer Reiter oben; Gerätekarte 300 px nach Prüfschritt, anderes Panel oben.
  Keine Konsolenfehler; Typprüfung, 31 Tests und Build fehlerfrei.

### Neues Feature: Physische Geräteannahme und Reparaturabwicklung (neu, Version 1.4)
- **Kunden bringen Geräte:** Besucher mit dem Anliegen „Defektes Gerät“ tragen einen Desktop-PC, ein Notebook oder
  einen Drucker herein – spontan oder zum vereinbarten Termin. Hersteller, Modell, Seriennummer, Fehler,
  Vorschäden und Zubehör sind je Besuch festgelegt.
- **Annahmeprotokoll** (Formular im Info-Panel): Kunde mit Kontaktdaten, Gerät laut Typenschild,
  Fehlerbeschreibung (Eingabe), sichtbare Beschädigungen und Zubehör (ankreuzen), Priorität und Fertigstellungstermin
  (Express +25 %). Daraus entsteht automatisch ein Reparaturticket im Ticketsystem.
- **Physisches Gerät:** Nach der Annahme liegt das Gerät auf der Empfangstheke, lässt sich aufheben, tragen und
  abstellen; sein Ort wird gespeichert. Jedes Gerät gehört genau zu einem Ticket und einem Kunden.
- **Reparatur am Montageplatz:** Desktop-PCs öffnen sich in der vorhandenen PC-Montage (Kundenteile, Defekt, POST,
  Neuinstallation, Treiber, Belastungstest). Notebooks und Drucker werden mit Prüfschritten untersucht, deren
  Ergebnisse nicht immer eindeutig sind; danach Diagnose festlegen und reparieren. Fehlerbilder: PC startet nicht /
  Netzteil, RAM, SSD, Überhitzung, Windows startet nicht, Treiber, WLAN-Modul, Drucker offline (Anschluss),
  Drucker nicht im Netz… (Netzwerk) und Papierstau (Einzugsrollen). Fehlende Ersatzteile (neu im Großhandel:
  Notebook-RAM, Notebook-Lüfter, WLAN-Modul, Einzugsrollen-Kit) → „Wartet auf Ersatzteile“.
- **Status** (Neu angenommen, Wartet auf Diagnose, In Bearbeitung, Wartet auf Ersatzteile, Reparatur
  abgeschlossen, Bereit zur Abholung, Abgeschlossen) in der Ticketliste, im Ticketdetail (mit Standort des Geräts),
  in der Kundenverwaltung und auf der Gerätekarte.
- **Abholung:** Gerät zurück an den Empfang → Kunde wird benachrichtigt (NexOS-Mail, Meldung) und bekommt einen
  Abholtermin im Kalender. Er kommt wieder, der Spieler übergibt das Gerät, dokumentiert die Ursache und kassiert –
  die Rechnung (Arbeitslohn + Ersatzteile) wird im Wirtschaftssystem gebucht, der Kunde trägt sein Gerät hinaus.

### Getestet (Version 1.4)
- `npm test`: 31/31 bestanden, davon 10 neue Geräte-Tests (Gerät reproduzierbar und gültig; Annahme → Ticket +
  Gerät an der Theke, unvollständiges Protokoll abgelehnt, keine Doppelannahme; Status folgt dem Ort, Diagnose nur am
  Montageplatz, gleiche Symptome bei SSD/Windows; Ersatzteil fehlt → wartet → weiter, Teil berechnet; falsche
  Diagnose; Abholung mit Benachrichtigung, Termin, Übergabe nur mit Gerät, Buchung; Reklamation bei falschem
  Protokoll; Speichern/Laden ohne Verlust oder Duplikat; Desktop über die PC-Montage; neue PC-Regeln)
- Isolierter Testserver, kompletter Ablauf: Kundin klingelt mit Desktop-PC, Annahmeprotokoll mit echter
  Tastatureingabe (E schließt das Panel beim Tippen nicht), Gerät auf der Theke, aufheben, Spielstand neu laden
  (Gerät weiter in der Hand), auf den Montageplatz stellen („Wartet auf Diagnose“), PC-Montage mit Kundenteilen und
  defektem Netzteil, Rückgabe → „Reparatur abgeschlossen“, zur Theke → Mail + Abholtermin Tag 3 09:00, Kundin kommt,
  Übergabe ohne Ursache abgelehnt, mit Ursache 145 € gebucht (100 € Lohn + 45 € Netzteil), Ticket gelöst, Gerät
  entfernt. Notebook: Prüfschritte, Diagnose „Betriebssystem“, Reparatur (90 Min.). Status in Aufträgen und Kunden
  sichtbar; keine Konsolenfehler
- Typprüfung und Produktions-Build fehlerfrei

### Neues Feature: Spontane Kundenbesuche am Empfang (neu, Version 1.3)
- **Ankunft:** Kunden kommen unangemeldet über den Gehweg, stellen sich vor die Eingangstür und klingeln
  (Türklingel, Meldung im Spiel). Die HUD-Karte „Besucher am Empfang“ zeigt Kunde, Ort und Restwartezeit.
- **Eingang:** Der Glaseingang ist jetzt eine automatische Klarglas-Schiebetür mit Seitenteilen; davor liegt ein
  gepflasterter Vorplatz mit Hecken. Wartende Besucher stehen sichtbar vor der geschlossenen Tür; sie öffnet sich
  für den Spieler und für Besucher, die hindurchgehen.
- **Empfangen:** an der Tür („Kunden begrüßen und hereinbitten“) oder per „Türsummer“ am Empfangsrechner. Der Kunde
  geht zur Empfangstheke; das Gespräch zeigt Anliegen, Auftrag, Priorität, voraussichtliche Vergütung und Geduld.
- **Anliegen:** dringende PC-Hilfe, neuer PC, Netzwerkprobleme, Wartungsauftrag, Projektangebot, defektes Gerät,
  Frage zu einem laufenden Ticket, allgemeine Beratung. Selten: Großaufträge (+80 % Vergütung) und Eilfälle
  (kritisch, 4 Std. Frist).
- **Entscheidungen:** Auftrag annehmen (Ticket im Ticketsystem; ist Werkstatt/Labor/Server belegt, als offene
  Anfrage), Termin vereinbaren (Empfangskalender – der Kunde kommt dann wieder), warten lassen (Wartebereich,
  längere Geduld), abweisen (bei dringenden Anliegen −1 Reputation). Wartungsaufträge schließen einen
  Wartungsvertrag ab; Beratung macht aus Kontakten Interessenten.
- **Spielwelt:** 0–5 Besuche pro Werktag, häufiger mit höherer Reputation und größerem Team, nie zwei gleichzeitig
  an der Tür, sonntags geschlossen. Wer zu lange wartet, geht wieder (−1 Reputation). Der Empfangsrechner listet
  die heutigen Besuche mit Ergebnis.
- Besuche und ihr Status werden gespeichert; nach dem Laden steht ein wartender Kunde wieder da, ohne erneut zu klingeln.

### Getestet (Version 1.3)
- `npm test`: 21/21 bestanden, davon 8 neue Besucher-Tests (Erzeugung reproduzierbar, Tag 1/Sonntage ohne
  Besucher, Abstand/Zeitfenster, mehr Besuche bei hoher Reputation, Vielfalt; nur ein Besucher gleichzeitig, kein
  erneutes Auslösen, Geduld → gegangen −1 Reputation, danach der nächste; Speichern/Laden und alter Spielstand;
  Annehmen → Ticket in Bearbeitung; Eilfall und Abweisen; Termin + Folgebesuch genau einmal; Zeitsprung/Tagesende)
- Isolierter Testserver: Besucher kommt vom Gehweg, wartet vor geschlossener Tür, HUD-Karte mit Restzeit; nach
  Neuladen derselbe Besucher ohne erneutes Klingeln; Gespräch an der Tür, Weg durch die Tür zur Theke, Kopf folgt dem
  Spieler; „Auftrag annehmen“ → Ticket T-1004 in Bearbeitung; Rückweg Theke → Tür → Heckenlücke → Gehweg, danach
  entfernt; Türsummer und Besucherprotokoll am Empfangsrechner; Ersatzanliegen bei bereits laufender Reparatur;
  keine Spielfehler in der Konsole
- Typprüfung und Produktions-Build fehlerfrei

### Erweiterungen und Bugfixes (neu, Version 1.2)
- **Zufällige Lieferzeiten im Großhandel:** Jede Katalogposition erhält beim Bestellen einen eigenen Liefertermin –
  1–5 Spieltage (Spanne je Artikel um dessen typische Lieferzeit) und eine Uhrzeit zwischen 08:00 und 16:00 Uhr.
  Positionen einer Bestellung kommen dadurch oft an verschiedenen Tagen an. Der Termin wird beim Bestellen
  festgelegt und gespeichert (beim Laden nie neu gewürfelt). Ankunft automatisch ins Lager, NexOS-Liefermail und
  Meldung im Spiel; Zeitsprünge holen fällige Lieferungen nach, ohne doppelt zu liefern. Der Katalog zeigt die
  Spanne („2–4 Tage“), der Warenkorb den voraussichtlichen Zeitraum („Tag 5–7“).
- **Bugfix Empfangs-PC:** Der Monitor ragte in die hohe Thekenablage (2 × 4 × 60 cm Überschneidung). Der Arbeitsplatz
  steht jetzt 12 cm weiter hinten auf der Arbeitsfläche; Monitor, Tastatur und Maus stehen frei, die Theke und
  alle anderen Möbel blieben unverändert.
- **Bugfix Termine am Empfangs-PC:** Statt fester Termine von Tag 1 zeigt die Besucherverwaltung jetzt Wochentag,
  Uhrzeit und die Termine des aktuellen Tages (vergangene ausgeblendet, laufende markiert) sowie die nächsten zwei
  Tage. Termine entstehen je Tag einmal (reproduzierbar) und werden gespeichert: Kundenbesuche mit Anlass passend
  zum Kundenstatus, Vor-Ort-Wartung bei Wartungsverträgen, Teambesprechungen, Mitarbeitergespräche und
  Berufsschultage bei Personal, Klimawartung, Brandschutzprüfung, Steuerberatung, Bankgespräch bei Krediten,
  Außendienst des Großhändlers. Offene Großhandelslieferungen und Fristen angenommener Tickets erscheinen
  automatisch im Kalender ihres Tages. Sonntags geschlossen; Termine im Haus überschneiden sich nicht.
- **Automatische Tests:** `npm test` (Node-Test-Runner, ohne neue Pakete) mit 13 Tests für Lieferzeiten und Termine.

### Getestet (Version 1.2)
- `npm test`: 13/13 bestanden – Lieferspanne 1–5 Tage für alle 59 Katalogartikel, Uhrzeit im Zustellfenster,
  verschiedene Liefertermine je Position, unverändert nach dreimaligem Speichern/Laden, keine Lieferung vor dem
  Termin, Einzelzustellung mit genau einer Mail, keine Doppellieferung, Nachlieferung über Zeitsprung; Termine:
  Tag 1 wie bisher, Erzeugung genau einmal ohne doppelte IDs, Tageswechsel entfernt Vergangenes, Vielfalt über
  40 Tage (≥ 10 Anlässe, ≥ 8 Uhrzeiten), reproduzierbar, keine Überschneidungen (Tag 2–60), Speichern/Laden und
  alter Spielstand ohne Kalender, Anzeige vergangener/laufender Termine, Verknüpfung mit Lieferungen und Ticketfristen
- Isolierter Testserver: Empfangs-PC aus Mitarbeiter- und Besuchersicht (keine Überschneidung mit der Ablage,
  Bounding-Box-Prüfung vorher/nachher), Besucherverwaltung an Tag 1 um 10:15 (Lieferung als vorbei gezählt,
  Bäckerei Schmitz als nächster Termin), an Tag 9 mit neuen Kunden/Uhrzeiten, an Tag 12 mit der eigenen
  Katalogbestellung (2 Positionen an Tag 12 11:15 und Tag 13 15:30); Zustellung um 11:15 ins Lager mit Liefermail;
  keine Spielfehler in der Konsole
- Typprüfung und Produktions-Build fehlerfrei

### Erweiterung: Großhandel mit zwei Bestellbereichen (neu, Version 1.1)
- **Eigener Bereich „Großhandel“ im Firmenmenü** mit drei Reitern und Warenkorb (Suche, Kategorienfilter,
  Mengenwahl, Mengen im Warenkorb ändern/entfernen, Summen mit Versand, „Kostenpflichtig bestellen“).
  Das Inventar zeigt stattdessen einen Verweis mit der Ware, die gerade unterwegs ist.
- **Sofort lieferbar:** 9 wechselnde Angebote aus dem Katalog, neues Sortiment alle 2 Spieltage (je Tag
  reproduzierbar), begrenzter Bestand beim Großhändler, Preise meist 0–15 % über Listenpreis, Sonderangebote
  12–22 % darunter. Lieferung sofort ins Ersatzteillager, Kurierzuschlag 14,90 € je Bestellung (frei ab 400 €).
- **Erweiterter Katalog:** 59 Artikel in 13 Kategorien (Prozessoren, Mainboards, RAM, Grafikkarten, Netzteile,
  SSDs, HDDs, Kühler, Gehäuse, Lüfter, Netzwerkgeräte, Serverhardware, Zubehör) zum Listenpreis, Lieferzeit
  1–5 Spieltage je Artikel (seit 1.2 zufällig je Position, siehe oben), Versand 9,90 € je Bestellung (frei ab 250 €).
  Neu im Katalog: 39 Artikel, davon 20 PC-Bauteile mit vollständigen Kompatibilitätsdaten (in der PC-Montage
  nutzbar) sowie Netzwerkgeräte, Serverhardware und Zubehör (Lagerartikel, nicht im PC verbaubar).
- **Offene Lieferungen:** Bestellnummer, Artikel, Menge, Bestellzeitpunkt, voraussichtliche Lieferung und Status
  (bestellt → versandt → in Zustellung → geliefert), Teillieferungen je Position, Liste der zuletzt gelieferten Ware.
- **Wirtschaft und Lager:** Kosten werden bei der Bestellung sofort gebucht (Kategorie Hardware, Versand als eigene
  Buchung). Bestellte Ware zählt erst nach Eintreffen als Lagerbestand und wird dann automatisch übernommen.
- **NexOS-Posteingang:** Bestellbestätigung und Liefermail (mit noch ausstehenden Positionen); neue Mails erscheinen
  auch bei geöffnetem Posteingang. Dazu eine Benachrichtigung im Spiel.
- Bestellungen, Sortiment und Mails werden gespeichert; ältere Spielstände erhalten beim Laden sofort ein Sortiment.

### Getestet (Großhandel)
- Geprüft per Typprüfung, Build und Logik-/Klicktests im isolierten Testserver (automatische Tests erst ab 1.2).
- Sortiment: 9 Angebote, reproduzierbar je Tag, Wechsel am Tag 3 bzw. nach Zeitsprung
- Fehlerfälle: Menge über Restbestand, leerer Warenkorb, zu wenig Kapital – jeweils verständlich abgelehnt
- Gemischte Bestellung: Sofort-Teil sofort im Lager (Restbestand sinkt), Katalog-Teil nur „unterwegs“, Buchungen
  970,90 € inkl. 14,90 € Kurier und versandfreiem Katalog-Teil, Bestellbestätigung im Posteingang
- Status bestellt → versandt → in Zustellung; Zustellung am Liefertag 09:30 ins Lager mit Liefermail inkl.
  ausstehender Position; Teillieferung am Folgetag; Zeitsprung über mehrere Tage liefert alles nach
- Speichern/Laden mit offenen Lieferungen; älterer Spielstand ohne Großhandelsdaten
- Oberfläche: Suche (Fokus bleibt beim Tippen), Menge, Warenkorb, Bestellen, Wechsel zu „Offene Lieferungen“,
  keine horizontale Überbreite bei 1.280 px; NexOS-Posteingang aktualisiert sich live
- PC-Montage mit neuen Teilen (Big-Tower, X670E, R9 7900, AiO, 2 × DDR5 32 GB, GX 4060 Ti, 850 W): POST ok,
  Belastungstest „sehr gut“; ECC-Serverspeicher wird für Desktop-RAM-Slots abgelehnt; keine Konsolenfehler


### Phase 10 – Erweiterungen, Grafik, Sound und Optimierung (neu)
- **Statisches Batching** (`world/staticBatch.ts`): Nach dem Aufbau werden unbewegliche Bauteile je Objekt bzw.
  Raum, Material und Schatten-Einstellung zu einem Mesh verschmolzen. Interaktive Objekte, Ablageflächen und Wände
  bleiben dabei voll funktionsfähig (das verschmolzene Mesh bleibt Kind des Objekts und trägt dessen Kennung);
  aufnehmbare Gegenstände, ausgeblendete/transparente Teile und Teile, die sich bei einer automatischen
  Probe-Animation relativ zu ihrem Objekt bewegen, bleiben einzeln.
  Ergebnis (Median, GPU-synchronisiert, gleiche Standpunkte): 1.568 → 515 Meshes; Serverraum 971 → 285 Draw Calls,
  7,8 → 1,5 ms pro Bild; Werkstatt 635 → 252 Calls, 2,6 → 1,3 ms; Labor 2,4 → 1,1 ms; Büro/Empfang ca. halbiert.
- **Code-Splitting:** three.js als eigene, lange cachebare Datei; Server-Manager, Netzwerk-Labor und PC-Montage
  werden erst bei Bedarf geladen und im Leerlauf vorgeladen (erstes Öffnen 50–210 ms). Startladung
  943 kB statt 1.077 kB, keine Datei über 500 kB. Ladefehler führen sauber ins Spiel zurück.
- **Grafik:** drei Qualitätsstufen (Niedrig: 0,8× Auflösung, 1024er-Schattenkarte · Mittel · Hoch: weiche Schatten),
  **Tag-Nacht-Wechsel** vor den Fenstern (Tag → Dämmerung mit warmem Licht → Nacht mit Sternen und beleuchteten
  Fenstern) und angepasste Grundhelligkeit; **Leistungsanzeige** mit FPS, Draw Calls und Dreiecken.
- **Sound:** 5 neue prozedurale Effekte – Alarm (Sicherheitsvorfall), Kasse (Rechnung, Abschlag),
  Tastenanschläge in allen Terminals, Fehlerton (Fehlermeldungen), Fanfare (Stufenaufstieg, jetzt zentral für jede
  XP-Quelle); Büro-Atmosphäre: Mitarbeiter tippen hörbar, solange man im Hauptbüro ist.
- **Statistik & Erfolge** (Firmenmenü): Gesamtumsatz, Aufträge (pünktlich, durch das Team, nach Art), gebaute PCs,
  Übungen, Ziele, Vorfälle, bester Monat; **17 Erfolge** über alle Systeme mit Fortschrittsbalken und Meldung beim
  Freischalten.
- **Spieltempo** (Einstellungen): normal, ×2, ×4 Spielminuten pro Sekunde.
- **Balancing:** echte Sicherheitsvorfälle erst ab Tag 5 und Unternehmensstufe 2.
- Build-Vorschau als eigene Startkonfiguration `it-simulator-dist` (Port 5181).

### Getestet (Phase 10)
- Leistungsvergleich mit/ohne Batching (Entwicklungsschalter `?nobatch`), identische Interaktionsziele (20 von 20
  per Raster-Scan), identisches Ablegen auf Flächen, Türen öffnen weiterhin, optischer Vergleich
- Nachladen aller drei Werkzeuge inkl. ESC, zweites Öffnen sofort; Tag/Dämmerung/Nacht per Screenshot;
  Qualitätsstufen; Leistungsanzeige; alle neuen Sounds ohne Fehler; Erfolg freigeschaltet; Spieltempo exakt
  1/2/4 Min./Sek. und gespeichert
- Produktions-Build in der Vorschau: Start, Vorladen der Werkzeug-Dateien, Neues Spiel, Firmenmenü → Statistik –
  ohne Konsolenfehler

### Phase 9 – Cybersecurity und komplexe Kundenprojekte
- **Modul „Sicherheit“ im Server-Manager** (jede Umgebung):
  - **Sicherheitsaudit** mit 13–15 gewichteten Prüfpunkten (angelehnt an BSI IT-Grundschutz/DIN SPEC 27076):
    Kennwortlänge, Kontosperrung, MFA, Admin-Anzahl, offene RDP/SMB-Zugänge, kritische Updates, Firewall-GPO, EDR,
    Mail-Sandbox, Awareness, USB, Backups nach 3-2-1 mit Wiederherstellungstest, offene Freigaben, SSH-Härtung,
    Host-Firewall – Punktzahl, Note, Hinweis je Punkt.
  - **Schutzmaßnahmen:** MFA, EDR, Mail-Sandbox, Awareness-Schulung; **Router/Perimeter:** Portweiterleitungen,
    IP-Sperren; **Patchmanagement** je Server; **Mailfilter** (Absenderdomains); **Arbeitsplatz-Geräte** isolieren,
    wieder verbinden, neu aufsetzen; **Kontensicherheit** (Kennwort zurücksetzen, Sitzungen widerrufen,
    deaktivieren); **Wiederherstellung** verschlüsselter Freigaben aus der Sicherung (scheitert, solange ein
    infiziertes Gerät im Netz ist oder keine saubere Sicherung existiert); **DSGVO-Meldung** (Art. 33);
    **Ereignisprotokoll** mit Windows-Ereignis-IDs.
- **Linux-Konsole erweitert:** ps aux, top, kill, crontab -l/-r (-u), last, lastb, grep, ss -tlnp/-tnp, ufw
  (Schutz vor Selbstaussperrung), `sed -i 's/…/…/'` (Anführungszeichen werden korrekt verarbeitet), apt update/
  upgrade/list/install fail2ban; sshd übernimmt Änderungen erst nach `systemctl restart ssh`; per Cron gestartete
  Schadsoftware kommt nach einem bloßen `kill` wieder.
- **5 Sicherheitsübungen** (Übungen 11–15): Sicherheitsaudit, Brute Force auf RDP, Phishing mit Kontoübernahme,
  Ransomware (Reihenfolge: isolieren → Konto → Wiederherstellung → Neuaufsetzen → Meldung → EDR), kompromittierter
  Linux-Server mit Krypto-Miner.
- **Mehrstufige Kundenprojekte mit Abschlagszahlungen:** IT-Sicherheitskonzept für eine Praxis (4 Phasen, 96 h,
  ab Stufe 3), Ransomware-Notfall (3 Phasen, 8 h, kritisch), kompromittierter Webserver (3 Phasen). Jede
  abgeschlossene Phase wird sofort als Abschlag berechnet und von der Schlussrechnung abgezogen.
- **Echte Vorfälle in der eigenen Firma:** Wahrscheinlichkeit sinkt mit dem Audit-Ergebnis (ab Tag 3). Phishing
  (Mail-Sandbox, Schulung und MFA wehren ab), Brute Force auf offenes RDP (Kontosperrung/MFA wehren ab), Krypto-Miner
  bei offenem SSH mit Root-Login. Unbehandelt eskalieren Vorfälle nach 24 Spielstunden: Phishing → Ransomware
  (EDR stoppt sie), Ransomware → Ausfall (1.500 €) oder Datenverlust ohne Sicherung (4.500 €, −8 Reputation).
  Mitarbeiter im IT-Betrieb dämmen Vorfälle mit einer Chance abhängig von ihrer Sicherheitskompetenz ein.
  Schutzmaßnahmen der eigenen Firma kosten Lizenzen (MFA 40 €, EDR 120 €, Sandbox 60 € pro Monat, Schulung 450 €).
- Monitoring zeigt verschlüsselte Freigaben, infizierte Geräte, Vorfälle und auffällige Prozesse.
- 2 neue Wissensartikel (Incident Response, Systemhärtung), 3 neue Ziele (erste Sicherheitsübung, eigenes Audit
  ≥ 75, Vorfall gemeistert).

### Getestet (Phase 9)
- Alle 5 Übungen und 3 Projekte: Ausgangszustand ungelöst, Musterlösung gelöst (Logiktest inkl. Linux-Befehlsfolgen;
  Neustart des Miners nach `kill` ohne Cron-Bereinigung bestätigt; ufw verweigert Aktivierung ohne SSH-Regel)
- Ransomware-Projekt per Oberfläche: Wiederherstellung vor Isolation abgelehnt; Phase 1 → 390 €, Phase 2 → 520 €
  Abschlag, Schlussrechnung 390 € (Summe = 1.300 €)
- Eigene Firma: Brute Force durch Kontosperrung abgewehrt; Phishing ohne Reaktion → Ransomware → Datenverlust
  (−4.500 €, −8 Reputation); Phishing selbst eingedämmt und abgeschlossen (Ziel erfüllt); Mitarbeiterin im IT-Betrieb
  dämmt Brute Force selbstständig ein; Lizenzkosten erscheinen in den Fixkosten
- 143 Modulansichten in allen 15 Übungen ohne Laufzeitfehler; Build fehlerfrei

### Phase 8 – Mitarbeiter, Finanzen und Wirtschaft
- **Bewerbermarkt** (Firmenmenü → Mitarbeiter): Stellenanzeigen für fünf Rollen (IT-Support, Netzwerk-, System-
  administration, Hardware-Technik, Auszubildende FISI) für 250 € mit je drei Bewerbungen; alle paar Tage
  Initiativbewerbungen; Bewerbungen verfallen nach 10 Tagen. Fähigkeiten sind vor dem **Vorstellungsgespräch**
  (1 Spielstunde) nur als Spanne sichtbar, Eigenschaften (schnell, sorgfältig, kundenfreundlich, lernbereit,
  Teamplayer, unzuverlässig) erst danach. Gehaltswunsch im Vergleich zum Marktgehalt.
- **Einstellen:** Plätze wachsen mit der Unternehmensstufe (Stufe 1 = 1 … Stufe 4 = 4 Arbeitsplätze im Hauptbüro),
  Onboarding 800 €, automatisch angelegtes AD-Konto in der eigenen Domäne (Kennwortänderung bei erster Anmeldung).
  Mitarbeiter **sitzen sichtbar an ihren Plätzen** – E: Gespräch, F: Personalakte.
- **Führung:** Zufriedenheit strebt einem Zielwert zu (Gehalt im Vergleich zum Markt, Teamplayer, Kaffeebar);
  tägliches Gespräch (+6), Gehaltserhöhung +5 %/+10 %, Weiterbildungen (7 Kurse, 1–3 Tage, +10–15 Fähigkeit).
  Fähigkeiten wachsen mit der Arbeit, dadurch steigt auch das Marktgehalt. Bei Zufriedenheit unter 25 droht eine
  **Eigenkündigung** (7 Tage Frist, durch Gehaltserhöhung abwendbar).
- **Kündigen:** Probezeit (30 Tage) mit 2 Wochen, danach 4 Wochen Frist (§ 622 BGB, Freistellung), anteiliges
  Restgehalt, AD-Konto wird deaktiviert, das Team ist kurz verunsichert.
- **Delegieren:** Fernwartungs-, Server- und Netzwerktickets lassen sich im Ticket an eine Person „übergeben“
  (Anzeige von Dauer und Erfolgschance) oder werden von Mitarbeitern mit „selbstständig“ automatisch angenommen –
  jeweils an die Person mit der besten Chance (≥ 50 %). Dauer/Erfolg aus Fähigkeit, Schwierigkeit, Eigenschaften,
  Zufriedenheit und Zustand der eigenen IT. Erfolg: lösen, Ursache dokumentieren, abrechnen; Misserfolg: Eskalation
  an dich. Werkstatt- und PC-Bauaufträge bleiben Handarbeit des Inhabers.
- **IT-Betrieb:** Die eigene IT altert (temporäre Dateien, Logs, hängende Dienste, gesperrte Konten); geplante
  Sicherungen laufen täglich. Mitarbeiter im Bereich „IT-Betrieb“ beheben das automatisch; ohne sie wachsen die
  Alarme – ein kritischer Alarm auf SRV-01 verlangsamt das ganze Team.
- **Wartungsverträge** (Firmenmenü → Kunden): monatliche Pauschale für Kunden mit Zufriedenheit ≥ 60; Kapazität
  Inhaber 1 + 3 je Person im IT-Betrieb; unbetreute Verträge verärgern den Kunden bis zur Kündigung.
- **Finanzen:** Gehälter anteilig nach Beschäftigungstagen mit 21 % Arbeitgeberanteil; **Monatsabschluss** mit
  vereinfachter GuV und Steuervorauszahlung (30 % des Gewinns); **Kredite** (Annuitätendarlehen, Rahmen und Zins
  nach Stufe/Reputation, Tilgungsplan, Sondertilgung mit 1 % Vorfälligkeitsentschädigung); Dispozinsen 12 % p. a.;
  **Stundensatz** 45–95 €: Vergütung neuer Aufträge, Anfragehäufigkeit und Kundenzufriedenheit reagieren darauf,
  inkl. Schätzung des kostendeckenden Satzes. Buchungskategorien Personal, Kredit, Zinsen, Steuern.
- 4 neue Ziele (erstes Teammitglied, Delegieren, Wartungsvertrag, Monat mit Gewinn).

### Getestet (Phase 8)
- Stellenanzeige → Gespräch (+1 Std.) → Einstellen per Oberfläche; Platzgrenze je Stufe; AD-Konto angelegt
- Delegation: Support-Kraft löst Fernwartungsfälle (88–97 % Chance) inkl. Abrechnung; automatische Vergabe wählt die
  beste Person; Sysadmin auf Support-Ticket (31 %) scheitert → Eskalation; Übergabe über das Ticket-Formular
- Monatsabschluss nach 30 Tagen: Fixkosten, anteilige Gehälter + AG-Anteil, Zins/Tilgung, GuV-Bericht, keine Steuer
  bei Verlust; Kredit per Oberfläche, Stundensatz-Wirkung
- IT-Betrieb behebt über Nacht Plattenalarm und Dienstausfall; Wartungsvertrag 195 €/Monat; Kündigung in der
  Probezeit inkl. Kontosperre; Eigenkündigung nach Unzufriedenheit (Tag 4 angekündigt, Tag 11 ausgeschieden)
- Mitarbeiter im Büro sichtbar, Gespräch (E) und Personalakte (F); alle Firmenmenü-Bereiche fehlerfrei;
  Speichern/Laden inkl. älterer Spielstände ohne Personal-/Finanzdaten; Build fehlerfrei

### Phase 7 – Serveradministration
- **Server-Manager** – erreichbar über die Monitoring-Konsole im Serverraum (E; F zeigt die Monitoring-Übersicht mit
  Live-Werten der eigenen Server) und am Arbeitsplatz über NexOS → „Serververwaltung“. Er legt sich über NexOS bzw.
  das Firmenmenü; beim Schließen geht es dorthin zurück. Drei Umgebungen: **Übungen**, **Eigene Server**
  (SRV-01, HV-01, LNX-01 der eigenen Firma, frei verwaltbar) und **Kundenauftrag**.
- **Active Directory:** OUs, Benutzerkonten anlegen/bearbeiten/verschieben/deaktivieren/entsperren/löschen,
  Kennwort zurücksetzen, „Kennwort bei nächster Anmeldung ändern“, Gruppen anlegen und verschachteln (AGDLP),
  Anzeige der effektiven Mitgliedschaften inklusive „über Gruppe X“.
- **Freigaben & Rechte:** Freigabe- und NTFS-Berechtigungen (Lesen/Ändern/Vollzugriff, Zulassen/Verweigern),
  Berechnung des **effektiven Zugriffs** (Gruppen addieren sich, Verweigern hat Vorrang, über das Netz gilt das
  Minimum aus Freigabe und NTFS) mit Begründung und Übersicht für alle Benutzer.
- **Gruppenrichtlinien:** GPOs anlegen, aktivieren, mit Domäne/OUs verknüpfen, sechs Einstellungen
  (Bildschirmsperre, USB-Sperre, Kennwortlänge, Kontosperrung, Laufwerkszuordnung, Firewall);
  **Richtlinienergebnis (gpresult)** nach LSDOU – zuletzt angewendete GPO gewinnt, Kennwortrichtlinien nur auf
  Domänenebene.
- **DNS:** Forward-Lookupzone mit A-, CNAME- und MX-Einträgen, Prüfung (z. B. kein CNAME neben anderen Einträgen),
  **nslookup** mit CNAME-Kette und NXDOMAIN; ohne laufenden DNS-Dienst keine Auflösung.
- **DHCP:** Bereich (Start/Ende/Router/DNS/Leasedauer), Ausschlüsse, aktiv/inaktiv, Auslastung und freie Adressen,
  Warnungen bei Überschneidung mit festen Adressen, Adressen außerhalb des Netzes, erschöpftem Pool (APIPA).
- **Hyper-V:** Host-Ressourcen (RAM mit Host-Reserve, Speicher, vCPU), VMs erstellen/starten/herunterfahren/löschen,
  Prüfpunkte; Start nur bei genügend freiem RAM, Löschen nur ausgeschalteter VMs.
- **Datensicherung:** Ziele (NAS lokal, Cloud außer Haus) mit Kapazität, Aufträge (Quelle, Ziel, Zeitplan,
  Voll/inkrementell, Aufbewahrung), „Jetzt sichern“ (scheitert bei zu wenig Platz), Bereinigen alter Sicherungen
  (erst bei Aufbewahrung ≤ 30 Tage), **Testwiederherstellung**, Auswertung der **3-2-1-Regel**.
- **Monitoring:** Alarme werden aus dem tatsächlichen Zustand abgeleitet (Plattenbelegung, beendete Dienste,
  ausgefallene Linux-Dienste, DHCP-Auslastung, fehlgeschlagene Sicherungen, überbuchter Hyper-V-Host, gesperrte
  Konten), Server-Kacheln, „Beheben →“ springt ins passende Modul. Übersicht mit Datenträgerbereinigung und
  Dienststeuerung.
- **Linux-Konsole (Bash-Simulation):** virtuelles Dateisystem mit Besitzer/Gruppe/Rechten, `sudo`-Pflicht für
  Systemänderungen, ls -l/cd/cat/tail, df -h, du -sh, free -h, rm/truncate/mkdir/touch, chmod (oktal und
  symbolisch, -R), chown/chgrp, useradd/groupadd/usermod (-aG vs. -G inkl. Warnung), id/groups, systemctl
  status/start/stop/restart/enable/disable/--failed, journalctl, ip a, Befehlsverlauf (↑/↓).
- **10 Übungen** mit Zielen, drei Hilfestufen und Lernhinweis: Mitarbeiterin anlegen (AGDLP), Praktikant sieht zu
  viel (NTFS), GPO Arbeitsplatzsicherheit, DHCP-Pool erschöpft, DNS-Umzug + CNAME, Backup nach 3-2-1, Hyper-V-Ressourcen,
  Linux-Webserver bei voller Platte, Linux-Deploy-Benutzer und Rechte, Monitoring auf Grün.
- **Serveraufträge als Tickets** („Serverauftrag“): Personalwechsel (On-/Offboarding), Datensicherung einrichten,
  Website offline (Linux). Die Umgebung trägt den Kundennamen; das Ticket ist gelöst, sobald alle Anforderungen
  erfüllt sind. Hilfestufe 3 zählt wie bei anderen Tickets.
- 2 neue Ziele (erste Server-Übung, fünf Server-Übungen).

### Getestet (Phase 7)
- Alle 10 Übungen und 3 Kundenaufträge: Ausgangszustand nicht gelöst, mit Musterlösung vollständig gelöst
  (automatischer Logiktest, Linux-Teil mit echten Befehlsfolgen inkl. „Permission denied“ ohne sudo)
- Über die Oberfläche: Übung 1 (Konto anlegen + Gruppe → effektive Mitgliedschaft über DL-Gruppe), Übung 3 (GPO
  anlegen, verknüpfen, RSoP), Übung 8 per Tastatur im Linux-Terminal gelöst; Ziel „Erste Schritte als Admin“ vergeben
- Alle Module in allen Übungen und der eigenen Umgebung ohne Laufzeitfehler gerendert
- Kundenauftrag Datensicherung: Annahme → Server-Manager öffnet „Kundenauftrag“ → zwei Aufträge angelegt, gesichert,
  Wiederherstellung getestet → automatisch gelöst → Abschluss 340 € → Umgebung wieder frei
- Serverraum: E öffnet den Server-Manager (Eigene Server), F die Monitoring-Übersicht; ESC kehrt korrekt ins Spiel bzw.
  zu NexOS zurück; Speichern/Laden des Serverzustands; Produktions-Build ohne Fehler

### Phase 6 – Netzwerk-Labor und Netzwerksimulation
- **Netzwerk-Labor** (Laptop auf dem Labortisch → E; F zeigt weiterhin die Labor-Topologie): Topologie-Editor mit
  Gerätepalette, Kabel-Werkzeug (Endgeräte verbinden sich mit einem Access Point per WLAN), Verschieben, Löschen,
  Port-Beschriftung, effektive IP-Adresse an jedem Gerät, Pfad-Hervorhebung nach Tests.
- **10 Gerätetypen:** Router, Switch, Managed Switch, Firewall, Access Point, Server, Client-PC, Netzwerkdrucker,
  NAS und Internet-Anschluss (Provider 203.0.113.1/30, öffentliche Ziele 8.8.8.8, 1.1.1.1, example.com).
- **Konfiguration:** Hosts statisch/DHCP (IP, Maske, Gateway, DNS); Router-Schnittstellen inkl. 802.1Q-Subinterfaces,
  NAT, DHCP-Bereich je Schnittstelle, statische Routen/Default-Route; Firewall mit Zonen, geordneten Regeln
  (Aktion, Quelle/Ziel als CIDR, Protokoll, Port) und Standardrichtlinie; Managed Switch mit Access-/Trunk-Ports,
  VLAN-IDs und erlaubten VLANs; Server-Dienste (Web, Datei, DNS mit A-Records, DHCP), SSID am Access Point.
- **Simulation auf echten logischen Zuständen** (`systems/network/sim.ts`):
  Schicht 2 – Frames über Kabel/WLAN, Switches fluten, Managed Switch filtert/taggt nach VLAN, Router-Subinterfaces
  terminieren Tags → Broadcast-Domänen; DHCP nur aus dem eigenen Segment (sonst APIPA);
  Schicht 3 – eigenes Subnetz per ARP, sonst Standardgateway, Router-Weiterleitung (direkt verbunden vor statischen
  Routen, längster Präfix, TTL gegen Schleifen), NAT und Rückübersetzung, private Adressen im Internet nicht routbar,
  zustandsbehaftete Firewall; DNS-Auflösung über den eingetragenen DNS-Server (inkl. Weiterleitung externer Namen),
  Dienstprüfung per Port; Hin- und Rückweg werden geprüft.
- **Verbindungstest** (Ping, Web/80, DNS/53, SMB/445, Druck/9100) mit Weg Hop für Hop und präziser Diagnose samt
  „Warum?“-Erklärung (z. B. „ARP ohne Antwort“, „Gateway nicht im Subnetz“, „keine Route“, „NAT fehlt“,
  „Firewall blockiert …“, „NXDOMAIN“, „Dienst läuft nicht“, „APIPA“).
- **8 Übungen** mit Zielen (auch Negativziele wie „darf NICHT erreichbar sein“), drei Hilfestufen und Lernhinweis:
  erstes Netzwerk, falsches Subnetz, DHCP, Internet (WAN/Default-Route/NAT), DNS-Fehler, VLAN-Trennung,
  Inter-VLAN-Routing (Router on a Stick), Firewall/DMZ. XP beim ersten Lösen; Fortschritt wird gespeichert.
- **Freies Labor** zum Ausprobieren und **Kundenprojekte als Tickets** („Netzwerkprojekt“): Zahnarztpraxis
  (Patienten-WLAN per VLAN trennen, ab Stufe 2) und Fahrschule (neues Büronetz mit Internet). Das Ticket ist gelöst,
  sobald alle Anforderungen im Labor erfüllt sind.
- 2 neue Ziele (erste Übung, fünf Übungen).

### Getestet (Phase 6)
- Alle 8 Übungen und 2 Projekte: Ausgangszustand nicht gelöst, mit Musterlösung vollständig gelöst (automatischer Logiktest)
- Diagnosen für 10 typische Fehler geprüft (fehlende Route, fehlendes NAT, APIPA, falsches Gateway, Dienst fehlt,
  falscher DNS-Server, falscher A-Record, NXDOMAIN, Firewall, fehlendes Subinterface)
- Über die Oberfläche: Übung 1 per Kabel-Werkzeug + IP-Eingabe gelöst (XP, Ziel erreicht); Übung 7 per Trunk-Port und
  Subinterface-Formular gelöst; Pfad wird hervorgehoben
- Kundenprojekt Praxis: Annahme → Labor → VLAN 30 → automatisch gelöst → Abschluss 420 € → Labor wieder frei
- Freies Labor (Geräte hinzufügen, nur ein Internetanschluss), Speichern/Laden des Laborzustands, Öffnen über den Laptop

### Phase 5 – Kundenaufträge und Ticketsystem
- **Ticketsystem** mit Nummer, Kunde, Problem (Kundenzitat), Priorität, Schwierigkeit, Aufgaben-Checkliste,
  Vergütung, Frist und Status (Anfrage → In Bearbeitung → Abgeschlossen / Abgelehnt / verfallen).
  Bedienung im **Firmenmenü → Aufträge** und in der neuen **NexOS-App „Tickets“** am Arbeitsplatz-PC.
- **Fristen (SLA) nach Priorität:** kritisch 4 h, hoch 8 h, normal 24 h, niedrig 48 h Spielzeit. Überschreitung:
  Warnung, −30 % Arbeitslohn, −2 Reputation, sinkende Zufriedenheit. Anfragen verfallen nach 6 h (−1 Reputation).
- **Abschluss:** Ursache dokumentieren (Auswahl, richtige Ursache gibt Bonus), Rechnung (Arbeitslohn +
  Ersatzteile zum Listenpreis), Buchung als Einnahme, XP, Reputation; Kundenstatus Kontakt/Interessent →
  Kunde → Stammkunde (ab 3 Aufträgen), Kundenzufriedenheit.
- **Drei Hilfestufen** je Ticket (Hinweis, Erklärung, Lösungsvorschlag – halbiert die XP) und Lernhinweis nach Abschluss.
- **Reparaturaufträge (Werkstatt):** Das Kundengerät erscheint am Montageplatz. Defekte Bauteile verursachen
  echte Symptome (3 Pieptöne bei defektem RAM, „PC tot“ bei defektem Netzteil). Ausgebaute Kundenteile liegen
  neben dem Gerät (Defekt bleibt am Teil, Ausschlussverfahren möglich), Ersatz aus dem Lager wird berechnet,
  Rückgabe nur mit bestandenem Test und mindestens gleicher RAM-Ausstattung.
- **Fernwartung (NexOS-App „Fernwartung“):** Terminal auf dem Kunden-PC bzw. Domain Controller mit
  logischem Netzmodell (Subnetz, Gateway, APIPA, DHCP-Lease, DNS-Server-Typ: DC kennt interne Namen,
  öffentliche DNS nicht), Active Directory und Druckwarteschlange. Befehle: ipconfig (/all, /renew, /release,
  /flushdns), ping, nslookup, tracert, netsh (Adresse/DNS statisch oder DHCP), Get-ADUser, Unlock-ADAccount,
  Enable-ADAccount, net user (inkl. Kennwortrichtlinie), Get-Printer, Get-PrintJob, Restart-Service Spooler,
  net stop/start spooler. Die Lösung wird automatisch erkannt („Kunde bestätigt“).
- **PC-Aufträge:** Kundenvorgaben (RAM, SSD, Grafik, Mindestnote) – passende fertige PCs werden ausgeliefert
  und zum Festpreis berechnet.
- **9 Auftragsvorlagen:** PC piept (RAM defekt), PC tot (Netzteil), falsche statische IP, APIPA nach
  Stromausfall, falscher DNS (2 Varianten), Konto gesperrt, Kennwort abgelaufen, Druckwarteschlange hängt,
  Büro-PC bauen, CAD-Workstation (ab Stufe 3).
- **Auftragseingang:** erste Anfragen gescriptet (Bäckerei 10:30, Kanzlei 13:00 an Tag 1), danach zufällig zu
  Geschäftszeiten alle 2,5–5 Spielstunden (häufiger bei hoher Reputation), max. 4 gleichzeitig.
- 3 neue Kunden (8 insgesamt), neue CPU (Corelis i3-13100), 2 neue Ziele (erster Auftrag, Fernwartung).

### Getestet (Phase 5)
- Bäckerei-Auftrag komplett: Annahme → Gerät am Montageplatz → POST mit Piepcode → Ausschlussverfahren →
  Rückgabe mit zu wenig RAM verweigert → Ersatz gekauft und eingebaut → Test → Rückgabe → Abschluss ohne Ursache
  verweigert → Abschluss mit Ursache: 133 € (95 € + 38 € Teil), Kunde wird „Kunde“, Ziel erreicht
- Kanzlei-DNS-Fall über NexOS: Ticket-App → Annehmen → Fernwartung → Diagnose → netsh-Fix → automatisch gelöst
- Alle 6 Fernwartungs-Szenarien per Logiktest lösbar; Gegenproben (falsches Gateway, öffentlicher DNS) korrekt
- PC-Auftrag: PC mit Note „befriedigend“ abgelehnt, „sehr gut“ ausgeliefert (1.150 €)
- Fristüberschreitung (−30 %, −2 Rep., Zufriedenheit sinkt), verfallene Anfrage, Zufallsgenerator nur 08–18 Uhr
- Fehler gefunden und behoben: doppelt erzeugtes Ticket, wenn mehrere Zeitereignisse gleichzeitig fällig wurden

### Phase 4 – PC-Building-System
- **Montageplatz** auf der Reparatur-Werkbank (Werkstatt): Das 3D-Modell des PCs baut sich dort Teil für Teil auf.
  E öffnet das **Montage-Fenster** mit drehbarer 3D-Vorschau (Maus ziehen / Mausrad), Leistungsanzeige
  (Bedarf vs. Netzteil) und einer Schrittleiste: Hardware → BIOS → Betriebssystem → Treiber → Updates →
  Funktionstest → Fertig.
- **Hardware-Katalog** mit 23 Teilen in allen 11 Kategorien (Gehäuse, Mainboard, CPU, Kühler, Wärmeleitpaste,
  RAM, GPU, Netzteil, SSD, HDD, Lüfter) und echten Kompatibilitätsdaten; **Großhandel** im Firmenmenü →
  Inventar (Lieferung sofort ins Lager, als Hardwarekosten gebucht).
- **Einbauregeln mit verständlichen Fehlermeldungen + „Warum?“-Erklärung:** Formfaktor Mainboard ↔ Gehäuse,
  CPU-Sockel, Wärmeleitpaste vor dem Kühler, Kühler-Sockelhalterung, Kühlerhöhe, GPU-Länge, DDR4/DDR5,
  belegte Steckplätze (keine Doppelbelegung), Ausbau-Reihenfolge (z. B. Mainboard erst ohne CPU/RAM),
  Wärmeleitpaste wird beim Abnehmen des Kühlers verbraucht.
- **POST beim Einschalten:** kein Netzteil, keine CPU, kein Kühler (Thermal Shutdown), kein RAM (Piepcode),
  F-CPU ohne Grafikkarte (kein Bild), Hinweis bei fehlendem Laufwerk.
- **BIOS (UEFI-Oberfläche):** Anzeige von CPU, Temperatur, RAM-Menge/-Takt/Kanalmodus, Laufwerken;
  Einstellungen Boot-Modus, Secure Boot, TPM 2.0, XMP/EXPO, 1. Bootgerät.
- **Betriebssystem:** NexOS 11 prüft UEFI, TPM, Secure Boot und Start vom USB-Stick; Auswahl des
  Ziel-Laufwerks; Installation (SSD 25 Min., HDD 55 Min. Spielzeit), GPT-Partitionierung.
- **Treiber:** Neustart-Prüfung (USB-Boot-Schleife, PXE), Geräte-Manager – ohne LAN-Treiber kein Download.
- **Updates** und **Belastungstest:** Kühlleistung vs. CPU-Abwärme (Throttling), Netzteil-Reserve (30 %),
  Single-/Dual-Channel, RAM-Takt ohne XMP, Systemlaufwerk HDD vs. SSD, Gehäusebelüftung → Note
  (sehr gut … ausreichend / nicht bestanden).
- **Drei Hilfestufen** je Schritt (Hinweis, Erklärung, Lösungsvorschlag); der Lösungsvorschlag halbiert die XP.
- **Fertigstellen:** PC landet in „Fertige PCs“ (Inventar) mit Ausstattung, Note und Teilewert; XP abhängig
  von Note und Hilfe, Reputation; neues Ziel „Den ersten PC bauen“.
- Spielzeit läuft während der Montage; Bau-Zustand wird gespeichert.

### Getestet (Phase 4)
- Kauf von 12 Teilen über den Großhandel (Kapital und Bestand korrekt, 11 Hardwarebuchungen)
- Fehlerfälle: ATX-Board in Micro-ATX-Gehäuse, AM5-CPU auf LGA1700, Kühler ohne Paste, AM5-Kühler auf LGA1700,
  DDR5 in DDR4-Slot, Tower-Kühler/lange GPU im Mini-Gehäuse, Mainboard-Ausbau mit Komponenten
- POST ohne CPU und mit F-CPU ohne GPU; erfolgreicher POST → BIOS
- OS-Installation nacheinander blockiert durch Bootreihenfolge, Legacy-Modus, TPM – nach Korrektur installiert
  (+25 Min.); USB-Boot-Schleife erkannt; Chipsatz-Treiber ohne LAN blockiert
- Belastungstest: R7 7700X mit Standardkühler → nicht bestanden (Throttling) + 4 Warnungen;
  sauber konfigurierter PC → „sehr gut“
- Fertigstellen → Ziel erreicht, +270 XP (Stufe 2), PC in der Liste; Modell auf dem Montageplatz sichtbar

### Phase 3 – Dashboard, Spielmenüs und Unternehmensverwaltung
- **Firmenmenü (Taste Tab)** mit Seitenleiste und 10 Bereichen; die 3D-Welt bleibt dahinter sichtbar,
  die Spielzeit läuft weiter. Schließen mit Tab, ESC oder Klick daneben. Inhalte aktualisieren sich live
  (Scrollposition bleibt erhalten).
  1. **Dashboard:** Firmenkapital (mit Reichweite), Reputation (mit Stufe), aktive Aufträge, offene Tickets,
     Mitarbeiter, Tagesumsatz, Unternehmensstufe; Kapitalverlauf, aktuelles Ziel, Tagesplan, letzte Buchungen
  2. **Aufträge:** Ticket-Tabelle (wird ab Phase 5 befüllt) und offene Kundenanfragen
  3. **Kunden:** Kundenkartei mit 3 Kunden (Status, Kontakt, Ausstattung, Notizen, Zufriedenheit)
  4. **Mitarbeiter:** eigenes Fähigkeitsprofil (wächst durch praktische Arbeit), Personal und Kapazität
  5. **Finanzen:** Kennzahlen, Kapitalverlauf, Einnahmen/Ausgaben der letzten 7 Tage, Fixkosten,
     Stromkosten je Bereich, Buchungsliste mit Kategoriefilter
  6. **Inventar:** Lagerbestand mit Wert und **Entnahme** (Bauteil kommt als beschrifteter Karton in die Hand),
     Aufenthaltsort aller Werkzeuge und Gegenstände
  7. **IT-Labor:** Hosts des Firmennetzes, Prüfstand-Status, geprüfte Bauteile, Labor-Geräte
  8. **Wissensdatenbank:** 8 Artikel (neu: Subnetting in der Praxis, RAID-Level, Datenschutz/TOMs), Lesefortschritt
  9. **Firmenentwicklung:** Stufe/XP, Reputationsstufen, **4 kaufbare Ausbauten mit echter Wirkung**
     (Firmenwebsite +5 Reputation, Diagnose-Software Pro halbiert Testzeiten, Energiesparpaket −20 % Strom,
     Kaffeebar Premium doppelte Kaffee-Wirkung), Meilensteine
  10. **Einstellungen**
- **Wirtschaftssystem:** Strom wird zum Ende jedes Spieltags gebucht (28 kWh × 0,32 €), Miete, Internet und
  Versicherung (1.354 €) zum Ende jedes 30. Tages; Kapitalverlauf pro Tag; Tagesabschluss-Meldung;
  Warnungen bei knapper Liquidität oder Minus. Übersprungene Tage werden korrekt nachgebucht (eine Sammelmeldung).
- **Diagramme** (SVG, ohne Bibliothek): Linien- und Balkendiagramm mit Hover-Tooltip, Legende, Tabellenansicht;
  Farben gegen die dunkle Oberfläche auf Farbsehschwächen geprüft; werden in tatsächlicher Breite gezeichnet
- Spielstand speichert zusätzlich: Kunden, Ausbauten, Abrechnungsstand, Kapitalverlauf, Tickets, entnommene Teile
  (ältere Spielstände werden ohne rückwirkende Kosten übernommen)

### Getestet (Phase 3)
- Alle 10 Bereiche zeichnen fehlerfrei; Tab öffnet/schließt, ESC schließt
- Tageswechsel: 8,96 € Strom gebucht, Kapitalverlauf ergänzt; 30 Tage übersprungen → Kapital exakt
  5.000 − 30 × 8,96 − 1.354 = 3.377,20 €, nur eine Sammelmeldung
- Entnahme SSD → Karton in der Hand → Prüfstand → Test bestanden → wieder eingelagert (Bestand stimmt)
- Entnommenes Netzteil fallen gelassen → gespeichert → neu geladen → liegt wieder dort
- Ausbau Website (Stufe 1) gekauft; Diagnose-Software Pro erst ab Stufe 2 freigeschaltet, danach Testzeit 35 → 18 Min.

### Phase 2 – Büro, Werkstatt und interaktive Gegenstände
- **Tragesystem:** Gegenstände mit **E** aufheben, in der Hand tragen (eigene View-Model-Ebene, ragt nie
  in Wände), mit **E** auf Tischen, Werkbänken, Regalen und Böden ablegen, mit **Q** fallen lassen,
  mit **F** untersuchen – auch den Gegenstand in der Hand. Blauer Ring zeigt die Ablagestelle.
- **14 bewegliche Gegenstände:** Mainboard, Grafikkarte, 2 RAM-Module, Multimeter, Wärmeleitpaste,
  Werkzeugkoffer, ESD-Armband, Schraubendreher-Set, IT-Notfallhandbuch, USB-Recovery-Stick, Lieferkarton
  (+ unsichtbarer Mindest-Trefferbereich, damit kleine Teile leicht anvisierbar sind)
- **Positionen werden gespeichert** (auch „in der Hand“ und „eingelagert“) und beim Laden wiederhergestellt
- **„Hände voll“:** Mit vollen Händen lässt sich nichts weiteres aufheben; zielt man dabei auf eine freie
  Fläche, wird stattdessen dort abgelegt
- **Schubladen:** Werkbank-Schublade (ESD-Armband, Schraubendreher) und Rollcontainer im Büro
  (Notfallhandbuch, Recovery-Stick) – animiert, Inhalt nur bei geöffneter Schublade greifbar
- **Prüfstand + Diagnose-PC (Werkstatt):** Bauteil auf den gelben Prüfstand legen (Ring wird grün, rastet ein),
  am Diagnose-PC Test starten → Testprotokoll, Ergebnis, Lernhinweis, Spielzeit läuft weiter.
  Das gebrauchte DDR4-Modul ist reproduzierbar defekt (passt zur Kundenanfrage der Bäckerei).
- **Wareneingang:** Um 09:30 Uhr Spielzeit klingelt es, am Empfang steht ein Paket (Lieferschein untersuchbar).
  Ins Ersatzteillager tragen → **echter Lagerbestand** im Spielstand (2 × SSD, 1 × Netzteil, 2 × DDR5).
  Einzelne Bauteile lassen sich ebenfalls einlagern; das Lager-Panel zeigt Bestand und Warenwert.
- **Zeitgesteuerte Ereignisse** (`systems/schedule`), auch beim Laden eines späteren Spielstands korrekt
- **2 neue Ziele:** „Wareneingang“ und „Defekt finden“ (mit XP und Reputation)
- **Sound (prozedural, Web Audio, keine Dateien):** Schritte (gehen/rennen), Aufheben/Ablegen/Fallenlassen,
  Schiebetüren, Schubladen, Kartenleser (OK/verweigert), Drucker, Kaffeemaschine, Türklingel, Einlagern,
  NexOS-Start und Klicks, Benachrichtigungen; **Raumklang**: Server-Brummen, das zum Serverraum hin anschwillt
- **Einstellungen:** Lautstärke, Raumklang an/aus; Steuerungshilfe um F und Q ergänzt
- HUD: Prompt mit mehreren Aktionen (E / F / Q), Anzeige „In der Hand“
- Spiel lädt jetzt auch in einem Hintergrund-Tab vollständig (kein Warten auf `requestAnimationFrame`)

### Phase 1 – Grundgerüst
- Vite + TypeScript (strict) + Three.js 0.170 + Zustand, modulare Struktur (siehe DEVELOPMENT.md)
- Gebäude mit Empfang, Hauptbüro, PC-Werkstatt, Netzwerk-Labor, Serverraum und Flur; Schiebetüren,
  Zutrittskontrolle Serverraum, Glaswand, Fenster mit Ausblick, PBR-Materialien, Schatten
- First-Person-Steuerung mit Kollision, Springen, Rennen, Kopfwippen; Raumerkennung
- Interaktionssystem mit Verdeckung und Auswahlrahmen; Info-Panels mit Wissens-Hinweisen
- NexOS am Arbeitsplatz: Anmeldung, Posteingang, Terminal (ping, ipconfig, nslookup, tracert, arp …),
  Firmenübersicht, Wissensdatenbank, Notizen
- Kapital, Reputation, XP/Stufen, Spielzeit, 6 Einstiegsziele
- Start-, Pause- und Einstellungsmenü; Speichern/Laden/Zurücksetzen über IndexedDB, Autosave

### Getestet (Phase 2)
- Aufheben → Prüfstand (Einrasten) → Diagnose-Test → Ergebnis „defekt“, Flag + Ziel + Zeitfortschritt
- Schublade öffnen → ESD-Armband aufheben → untersuchen (F) → fallen lassen (Q)
- 09:30-Ereignis → Paket erscheint → tragen → einlagern → Bestand + Ziel + Benachrichtigungen
- „Hände voll“-Anzeige und Ablegen auf freier Fläche trotz anvisiertem Gegenstand
- Speichern → Neuladen → Fortsetzen: abgelegter Gegenstand liegt an derselben Position/Drehung
- Alle 16 Soundeffekte und der Raumklang laufen ohne Fehler; keine Konsolenfehler; Build fehlerfrei

## 🔧 Was noch fehlt
- Mögliche Erweiterungen nach Version 1.0: Vor-Ort-Einsätze beim Kunden, Mitarbeiter, die sich durchs Gebäude bewegen,
  Mehrspieler/Rangliste, weitere Szenarien
- Sicherheitsfunktionen sind vereinfacht: keine echte Paketanalyse/Forensik, Postfachregeln und VPN werden nur
  beschrieben, Vorfälle der eigenen Firma betreffen nur die Server-Umgebung (nicht das Netzwerk-Labor)
- Mitarbeiter bewegen sich nicht durch das Gebäude (sitzen an ihren Plätzen); Werkstatt- und PC-Bauaufträge sind nicht delegierbar
- Steuern stark vereinfacht (30 % Vorauszahlung je Gewinnmonat, kein Verlustvortrag, keine Umsatzsteuer)
- Serverwelt ist vereinfacht: kein Exchange/Mail-Server, keine Zertifikatsdienste, keine Reverse-Lookupzonen, keine
  DHCP-Reservierungen, Linux ohne Texteditor (Konfigurationsdateien nur lesbar) und ohne Paketverwaltung
- Die eigenen Server laufen unabhängig vom Netzwerk-Labor (keine gemeinsame Topologie)
- Netzwerk-Labor: kein IPv6, keine dynamischen Routingprotokolle (OSPF), kein Spanning Tree, keine Bandbreiten-/Latenzsimulation
- Vor-Ort-Einsätze beim Kunden (eigene 3D-Umgebung) sind noch nicht umgesetzt
- Bei negativem Kapital fallen Dispozinsen an; eine Insolvenz (Spielende) gibt es bewusst nicht

## 🐞 Bekannte Probleme
- Außendienst: Die Fahrt selbst ist ein Zeitsprung (keine Straßen zwischen den Orten); gefahren wird auf den
  Parkplätzen. Mehrere Kunden teilen sich einen Gebäudetyp (Schild und Ansprechpartner wechseln). Mitarbeiter
  übernehmen noch keine Außendienstaufträge (Delegation nur für Fernwartung, Server, Netzwerk). Höchstens zwei
  Fahrzeuge (zwei Stellplätze), höchstens zwei offene Außendienstaufträge gleichzeitig.
- Unternehmensausbau: Räume lassen sich nicht wieder kündigen und Möbel nicht verkaufen oder umstellen. Ein
  zusätzliches Netzwerk-Labor gibt es nicht (das Labor bearbeitet weiterhin ein Kundenprojekt gleichzeitig). Der
  Hauptbau selbst bleibt unverändert; „größere Werkstatt“ und „größerer Empfang“ sind als Werkstatt 2 bzw.
  Empfangslounge umgesetzt.
- Großhandel: Bestellungen lassen sich nicht stornieren; der Warenkorb wird nicht gespeichert (nur während der
  Sitzung). Liefertermine sind zufällig, werden aber eingehalten (keine nachträglichen Verzögerungen oder
  Fehllieferungen).
- Empfangskalender: Termine sind informativ – Besucher erscheinen nicht als Figuren, und das Verpassen eines
  Termins hat keine Folgen. Die Lieferung von Tag 1 bleibt das bekannte Paket-Ereignis um 09:30.
- Automatische Tests decken nur die Spiellogik (Großhandel, Termine, Besucher) ab, nicht die 3D-Welt oder Oberfläche.
- Besucher laufen feste Wege und weichen dem Spieler beim Gehen nicht aus; im Stand haben sie eine Kollision.
  Gespräche sind fest formuliert (keine Dialogbäume).
- Geplante Kundentermine aus dem Kalender erscheinen nicht als Figur – nur am Empfang vereinbarte Folgetermine.
- Geräteannahme: Notebooks und Drucker werden über Prüfschritte im Panel repariert (keine eigene 3D-Zerlegung);
  der Drucker-„Netzwerk“-Fehler wird ohne Ersatzteil behoben. Zufällige Reparaturanfragen aus dem Ticketsystem
  (ohne Besuch) laufen weiterhin über das bisherige Kundengerät direkt am Montageplatz.
- Auf dem Montageplatz hat immer nur ein Gerät Platz; weitere Geräte können in der Werkstatt abgestellt werden.
- Der Vorplatz ist ein kleiner Bereich vor dem Eingang; die Umgebung dahinter ist ein Bild.
- **Pointer Lock in eingebetteten Vorschauen:** In manchen eingebetteten Browser-Panels steht Pointer Lock
  nicht zur Verfügung. Im normalen Browser (Chrome/Edge/Firefox) funktioniert es.
- **Nach ESC in einem Fenster** (Computer/Panel) muss einmal ins Spiel geklickt werden (Browser-Vorgabe).
- **Sound startet erst nach dem ersten Klick/Tastendruck** (Browser-Vorgabe für Audio).
- **Gegenstände haben keine Physik:** Abgelegte Teile können sich optisch überlappen, wenn man sie auf
  denselben Fleck legt; fallen gelassene Teile landen flach auf dem Boden.
- **Draw Calls:** Voreinstellung „Hoch“ verdoppelt sie durch den Normalen-Durchgang der Umgebungsverdeckung
  (bis ca. 1900 im Flur). Für schwache Grafikchips „Mittel“ (ohne AO) oder „Niedrig“ wählen; integrierte GPUs
  bekommen beim ersten Start automatisch „Mittel“.
- Detailkarten (Normal/Rauheit) erscheinen nach dem Laden bzw. nach einem Wechsel der Texturqualität erst nach
  einigen Sekunden (Berechnung in Portionen); in Hintergrund-Tabs dauert das wegen gedrosselter Timer länger.
- Unbeleuchtete Bildschirme werden mit Nachbearbeitung leicht angehoben (Ausgleich für das Tone-Mapping im
  Ausgabeschritt); bei Effekte „Aus“ wirken sie minimal anders.
- Die Dämmerung ist eine Überblendung zweier Ansichten und wirkt dabei etwas grau.
- Bundle: Spielcode 672 kB + three.js 546 kB (zusammen 377 kB gzip, inkl. Nachbearbeitung), Werkzeuge 182 kB
  werden nachgeladen.
- Server-Manager unter ca. 960 px Fensterbreite: Navigation wird zur Tableiste, die Aufgabenleiste rutscht nach unten.
- Netzwerk-Labor auf kleinen Bildschirmen: Die Arbeitsfläche skaliert mit, Beschriftungen werden unter ca. 1000 px Fensterbreite klein.
- Im Netzwerk-Labor wird beim Verbinden automatisch der erste freie Port gewählt; Ports lassen sich nur trennen, nicht gezielt auswählen.
- Reparaturaufträge belegen den Montageplatz – solange ein eigener PC-Bau läuft, kann kein Kundengerät angenommen werden.
- Ticketfristen laufen in Spielzeit weiter, auch während Menüs geöffnet sind (nicht im Pausemenü).
- Die 3D-Vorschau der Montage nutzt einen zweiten WebGL-Kontext; auf sehr schwachen Geräten kann das Öffnen kurz dauern.
- Die Bauteile im 3D-Modell sind vereinfacht (keine Kabel außer einem Bündel); Lüfter drehen.
- Firmenmenü auf sehr kleinen Fenstern (< 900 px Breite): Navigation wird zur Tableiste, alles bleibt bedienbar,
  ist aber eng.
- Keller: Die Treppe ist ein Übergang (Versetzen), kein durchgehendes Treppenhaus; Bestellungen lassen sich nicht
  stornieren; die Balance (Preise, Beute, Risiko) ist noch nicht in Testrunden abgestimmt.

## ▶️ Als Nächstes
Alle zehn geplanten Phasen sind umgesetzt (Version 1.0). Mögliche nächste Schritte: Feedback aus Testrunden mit
Auszubildenden einarbeiten, weitere Kundenszenarien und Übungen, Vor-Ort-Einsätze, Balancing nach Spielzeit-Daten.
