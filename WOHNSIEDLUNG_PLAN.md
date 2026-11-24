# Erweiterung W – Wohnsiedlung, Einbruch in Wohnungen, Loot, Inventar & Schnellzugriff

_Stand: 24.11.2026 · Zweig `godot-migration` · rein fiktive Spielmechanik_

Jede Phase wird einzeln freigegeben. Nach jeder Phase: Tests, Typprüfung, Build, Prüfung im Spiel (Test-Port 5180),
Eintrag hier und in `MIGRATION_FORTSCHRITT.md`.

## Bestandsaufnahme – worauf aufgebaut wird

| Vorhanden | Wo | Nutzung in W |
|---|---|---|
| Schattenmarkt (Darknet): Angebote, Bestellung in NXC, Lieferzeit, Betrug/Abfangen, Paket am Kellertreppenfuß | `src/systems/underground/underground.ts` (`placeOrder`, `processDeliveries`) | neue Kategorie **Ausrüstung**; Zustellung dieser Bestellungen an die **Paketstation** statt in den Keller |
| Einbruchssystem N1 (Kundengebäude): Tasche, Beute (`LootItem`), Wachen, Kameras, Fahndung, Hehler | `src/systems/night/*`, `src/world/rooms/nightOps.ts` | Fahndung, Hehler, Polizei, Ducken werden mitgenutzt; die N1-Tasche wird an das neue Inventar angebunden |
| Stadt als Daten (Straßennetz, Blöcke, Gebäude, Laternen, Bäume, GPS) | `src/data/city.ts` | neue Siedlung als zusätzliche Blockreihe, GPS/Verkehr funktionieren automatisch |
| Geriggte Menschen, Animationen, Fußgänger (`CrowdSim`), Verkehr | `src/world/characters/*`, `crowd.ts`, `trafficSim.ts` | Bewohner und Tages-NPCs der Siedlung |
| Nachtfenster, Laternenlicht, Sonnenstand | `atmosphere.ts`, `sky.ts` | Fensterlicht je Wohnung, TV-Flackern |
| NexOS am eigenen PC | `src/ui/os` | neue App **Datenträger-Analyse** |
| Spielstand (IndexedDB, Schema) | `gameStore.ts`, `shared/schemas/save.schema.json` | neue Bereiche `inventory`, `residential` mit Standardwerten für alte Spielstände |

Freie Tasten: **I** und **1–5** sind bisher unbelegt.

## Grundsatzentscheidungen

Vom Nutzer am 24.11.2026 bestätigt: Lage nördlich (1.), Ausrüstung und Wohnungseinbrüche **erst mit dem Keller**
(Firmenstufe 10, wie N1), Beginn mit W1.

1. **Lage:** neue Blockreihe nördlich des Nordrings (neue Ost-West-Straße), zwei bis drei Blöcke als Siedlung mit
   festem, handgestaltetem Lageplan statt Zufallsbebauung. Bestehende Blöcke behalten Seeds und Aussehen.
2. **Innenräume am Ort:** Wohnungen liegen *in* den Gebäudehüllen (nicht bei z = −900 wie die Kundenstandorte), damit
   man durch Fenster hineinsieht. Laden nach Entfernung: weit weg nur leuchtende Fenster mit Silhouetten, ab ≈ 45 m
   Möbel und Bewohner, ab ≈ 15 m bzw. im Gebäude volle Details. Möbel je Wohnung prozedural aus einem **Wohnungsprofil**
   (Seed) – keine zwei Wohnungen gleich.
3. **Ein Inventar für alles:** neues Spielerinventar (Gewicht + Tragfähigkeit aus Tasche/Rucksack). Die N1-Tasche
   wird darauf abgebildet, alte Spielstände werden übernommen.
4. **Bewohner-Simulation in zwei Stufen:** alle Bewohner laufen als billige Datensimulation (Zustand, Raum, Licht);
   nur Wohnungen in Spielernähe bekommen animierte Figuren (Obergrenze, z. B. 12 gleichzeitig).
5. **Geräuschsystem räumlich und günstig:** Geräuschereignisse (Stärke, Ort) gegen die Bewohner der *aktuellen*
   Wohnung bzw. Nachbarwohnungen – kein globales Abfragen.

## Phasen

### W1 – Inventar und Schnellzugriffsleiste
- Zustand `inventory`: Gegenstände (Definition + Instanzdaten wie Zustand, Inhalt eines USB-Sticks), Mengen/Stapel,
  Gewicht, Tragfähigkeit, Schnellzugriff 1–5, ausgewählter Platz – persistent.
- Itemkatalog: Kategorien Werkzeuge, Elektronik, Computer, Datenträger, Wertgegenstände, Ausrüstung, Sonstiges;
  Seltenheit, Gewicht, Verkaufswert, Beschreibung, Icon.
- Inventar-Fenster (I): dunkles UI, Raster mit Kategorien-Filter, Detailspalte, Gewichtsbalken; Aktionen aufnehmen,
  ablegen (liegt dann in der Welt), benutzen, verschieben (Drag & Drop), verkaufen (Hehler-/Ankaufspreis),
  auf Schnellzugriff legen.
- Leiste unten: `[1]–[5]` immer sichtbar, Auswahl hervorgehoben, Drag & Drop aus dem Inventar, Entfernen per
  Rechtsklick/Herausziehen.
- Eigene Icons als gezeichnete SVGs im Stil der Referenz (dunkel, Neon-Akzente).
- Tests: Gewicht, Stapeln, Speichern/Laden, alter Spielstand, Schnellzugriff.

### W2 – Darknet-Ausrüstung und Paketstation
- Neue Schattenmarkt-Kategorie **Ausrüstung**: Taschenlampe, Dietrich-Set, Umhängetasche, Rucksack, Handschuhe,
  leise Schuhe, Kopflampe, Glasschneider/Fensterkeil, Störsender für Bewegungsmelder (Spielwerte).
- Bestellablauf wie bestehend (NXC, Lieferstatus), Ziel aber **Paketstation** in der Stadt: Status
  bestellt → unterwegs → abholbereit (mit Fach-Nr. und Abholcode), Abholung vor Ort per Interaktion → ins Inventar
  (scheitert bei zu viel Gewicht). Lagerfrist, danach Rücksendung.
- Paketstation als 3D-Objekt mit Display, im GPS als Ziel.
- Wirkung der Ausrüstung: Taschenlampe/Kopflampe (Lichtkegel, aber sichtbar), Handschuhe (keine Spuren → weniger
  Fahndung), Tasche/Rucksack (Tragfähigkeit), Dietrich (Voraussetzung fürs Schloss-Öffnen), Schuhe (leiser).

### W3 – Wohnsiedlung (außen)
- Neue Straße und Blöcke im Stadtdatensatz, eingebunden in Verkehr, GPS, Minimap.
- Gebäudetypen: Einfamilienhaus, Reihenhauszeile, Mehrfamilienhaus (3–4 Geschosse, Treppenhaus) – vollständig
  modelliert (Dach, Fassade, Fensterrahmen, Haustür, Hintertür, Briefkasten, Klingel, Vordach, Hausnummer).
- Vorgärten, Hinterhöfe, Zäune, Hecken, Bäume, Gehwege, Mülltonnen, Parkbuchten mit geparkten Autos, Laternen.
- Fenster hell/dunkel nach Bewohnerzustand (vorerst Zeitplan, in W5 aus der Simulation).
- Kollision für alle Hüllen, keine offenen Flächen.

### W4 – Wohnungen innen
- Wohnungsprofile (Seed): Bewohnertyp (Student, Familie, Rentner, Gamer, Freiberufler …), Wohlstand, Aufmerksamkeit,
  Raumaufteilung aus Wohnzimmer, Schlafzimmer, Küche, Bad, Büro, Flur, Abstellraum.
- Prozedurale, profilabhängige Einrichtung (Sofa, Bett, Schränke, Küchenzeile, Schreibtisch mit PC, TV, Regale,
  Pflanzen, Teppiche), Lichtquellen je Raum, TV mit flackerndem Licht.
- Durchsuchbare Objekte je Raum (Nachttisch, Kommode, Kleiderschrank, Schreibtisch, Küchenschublade, TV-Schrank …).
- Laden nach Entfernung, gemeinsame Geometrie/Materialien (Instancing), Leistungsmessung.

### W5 – Bewohner und Tagesablauf (NPC-System)
- Eigenes System `src/systems/residents`: Tagesplan je Bewohner (Arbeit, Einkauf, zu Hause, schlafen, Nachteule),
  Zustände schläft / wach / am PC / fernsehen / kochen / unterwegs / nicht zu Hause; Wege zwischen Räumen.
- Darstellung: animierte Figuren in Wohnungen nahe dem Spieler, sonst nur Licht/Silhouetten; Licht pro Raum folgt
  dem Zustand. Tagsüber verlassen Bewohner das Haus, gehen spazieren/einkaufen, fahren mit dem Auto (Verkehr).
- Geräusche aus Wohnungen (TV, Musik, Küche) leise positionsbezogen.

### W6 – Einbruch in Wohnungen und Geräuschsystem
- Ablauf: Wohnung auswählen → beobachten (Fenster, Notizbuch mit Beobachtungen) → Zugang finden (Haustür,
  Hintertür, gekipptes Fenster, Kellertür; mit Dietrich-Mini-Spiel, nachts) → durchsuchen (Zeitbalken je Objekt) →
  einsammeln → verlassen.
- Geräuschsystem: Ereignisse (Tür, Schublade, Fallenlassen, Aufheben, Rennen, Umstoßen) mit Stärke und Radius,
  Dämpfung durch Wände/Stockwerke, Ducken/Schuhe/Handschuhe. Bewohner: schlafend → Weckschwelle, wach → nachsehen,
  Entdeckung → Flucht/Polizei (Fahndung aus N1). Dezente Lautstärkeanzeige im HUD.
- Bewohner mit hoher Aufmerksamkeit, Hunde/Nachbarn als seltene Zusatzrisiken (optional).

### W7 – Loot, Datenträger-Analyse und Abschluss
- Modulare Loot-Tabellen je Objekt × Profil × Seltenheit (gewöhnlich bis legendär), viele Nieten.
- Funde: Laptop, Smartphone, Geldbörse (Bargeld), externe Festplatte, USB-Stick, Schmuck, Bargeldverstecke,
  Konsole, Tablet …
- Datenträger am eigenen PC (NexOS-App „Datenträger-Analyse“): USB-Stick/Festplatte/Smartphone/Laptop untersuchen
  → seltenes Krypto-Wallet (zufälliges NXC-Guthaben), Fotos, Dokumente, uninteressant, beschädigt/leer.
- Verkauf über Hehler/Inventar, Balance gegen N1, Tests, Doku.

## Fortschritt

| Phase | Status |
|---|---|
| W1 Inventar & Schnellzugriff | ✅ 24.11.2026 |
| W2 Darknet-Ausrüstung & Paketstation | ✅ 24.11.2026 |
| W3 Wohnsiedlung außen | ✅ 24.11.2026 |
| W4 Wohnungen innen | ✅ 24.11.2026 |
| W5 Bewohner-NPC-System | ✅ 24.11.2026 |
| W6 Einbruch & Geräuschsystem | ✅ 24.11.2026 |
| W7 Loot, Datenträger-Analyse, Abschluss | ✅ 24.11.2026 |

## W1 – Ergebnis (24.11.2026)

**Neu:** `src/types/inventory.ts`, `src/data/inventoryItems.ts` (Katalog mit 31 Gegenständen in 7 Kategorien, 5
Seltenheitsstufen, Gewicht, Richtwert, Stapelgröße, Wirkung), `src/systems/inventory/inventory.ts` (Regeln, automatisch
im Kern freigegeben), `src/ui/inventory/InventoryUI.ts` + `itemIcons.ts` (gezeichnete SVG-Icons) + `inventory.css`,
`src/ui/Hotbar.ts`, `src/world/handItems.ts` (Lampe, abgelegte Gegenstände), `tests/inventory.test.ts` (10 Tests).

**Geändert:** `gameStore.ts` (Bereich `playerInv`, `updatePlayerInv`, Modus `inventory`, Speichern/Laden mit
Startausrüstung für alte Spielstände), `Game.ts` (I, 1–5, R, Fenster, Leiste, Laufgeschwindigkeit), `World.ts`,
`PlayerController.ts` (`gearFactor`), `HUD.ts`/`Menus.ts` (Tastenhilfe), `DevTools.ts` (Befehl `inv`),
`save.schema.json`, `main.ts`.

**Funktionen:**
- **I** öffnet/schließt das Inventar (Zeit läuft weiter). Raster 6 × 5, Kategorien-Filter mit Anzahl, Detailspalte
  (großes Icon, Seltenheit, Beschreibung, Menge, Gewicht, Zustand, Verkaufspreis, Status), Lastbalken.
- Aktionen: **Benutzen** (Doppelklick oder Knopf), **Verschieben/Tauschen/Stapeln** per Drag & Drop, **Sortieren**,
  **Ablegen** (1 / alle – liegt als Päckchen vor dem Spieler, bleibt gespeichert, **E** hebt auf), **Verkaufen**
  (1 / alle; saubere Ware als Privatverkauf zu 55 % aufs Firmenkonto, Ware aus Einbrüchen nur beim Hehler gegen NXC –
  Keller und Hehler-Kontakt nötig), **Auf Schnellzugriff legen**.
- Gewicht: 6 kg ohne Tasche, Umhängetasche +6 kg, Rucksack +18 kg; zu schwer → Aufnehmen/Aufheben scheitert mit
  Meldung; ab 75 % Last 10 % langsamer. Tasche abnehmen/ablegen nur, wenn der Rest tragbar bleibt.
- Wirkungen: Taschenlampe/Kopflampe (Lichtkegel aus der Blickrichtung, beim Fahren aus), Firmenhandy (Stadtplan, nur
  draußen), Energydrink (90 Spielminuten 12 % schneller), Geldbörse öffnen (zufälliges Bargeld, oft wenig/leer),
  Bargeld einzahlen, Tasche umhängen, Handschuhe/Schuhe anziehen (Wirkung beim Einbruch folgt in W6). Werkzeuge und
  Datenträger zeigen, wo sie eingesetzt werden (W6/W7).
- **Schnellzugriff 1–5** unten mittig, immer sichtbar: Belegung per Drag & Drop oder Knopf, Rechtsklick leert,
  Ziehen aus der Leiste ins Raster leert ebenfalls; **1–5** wählt (nochmals = abwählen, leere Plätze nicht wählbar),
  Auswahl hervorgehoben, Name blendet kurz ein; **R** benutzt den gewählten Gegenstand. Belegung, Auswahl, Tasche
  und abgelegte Gegenstände werden gespeichert.
- Startausrüstung (auch für alte Spielstände): Firmenhandy (Taste 1), Schlüsselbund, 2 Energydrinks.
- DEV-Befehl `inv <id|liste|alle> [anzahl]`.

**Geprüft:** `npm test` 177/177 (davon 10 neu), Typprüfung `src` fehlerfrei, `vite build` fehlerfrei. Im Browser
(Test-Port): Fenster, Detailansicht, echtes Maus-Drag-&-Drop ins Raster und auf die Leiste, Rechtsklick, Verkaufen
(+231 €), Geldbörse, Taschenlampe nachts auf der Straße, Ablegen → anvisieren → „Goldring – Aufheben“, Speichern →
Neuladen → Fortsetzen mit gleicher Belegung. Keine Konsolenfehler.

**Offen/Hinweis:** Die N1-Einbruchstasche (Kundengebäude) bleibt vorerst eigenständig; die Anbindung an Tasche/Rucksack
folgt mit W2. Bereits vorher vorhanden: `tsc -p tsconfig.node.json` meldet in `tests/map-projection.test.ts` ein
fehlendes `handbrake` (Stand Commit 157d9b9) – dadurch bricht `npm run build` vor dem Vite-Build ab.

## W2 – Ergebnis (24.11.2026)

**Neu:** `src/data/gear.ts` (Sortiment, Versandarten, Fristen, Lage der Paketstation), `src/systems/underground/gear.ts`
(Bestellung, Sendungsstatus `processGearShop` in der Simulationskette, Abholung), `src/ui/underground/gearView.ts` +
`gear.css` (Bereich „Ausrüstung“ im Schattenmarkt), `src/world/parcelStation.ts` (3D-Station mit Terminal und 24
Fächern), `tests/gear.test.ts` (11 Tests).

**Geändert:** `gameStore.ts` (Bereich `gearShop`, `updateGearShop`, Laden alter Spielstände), `simulation.ts`,
`types/inventory.ts`, `data/inventoryItems.ts` (Taschen mit Bonus für die Einbruchstasche), `systems/night/loot.ts`
(`bagCapacity` + `gearBagBonus`), `UndergroundUI.ts` (neuer Reiter mit Zähler), `World.ts`, `navigation.ts` und
`rooms/gps.ts` (Ziel Paketstation), `systems/inventory/inventory.ts` (Korrektur, siehe unten).

**Ablauf im Spiel:**
1. Kellerrechner → Schattenmarkt → **Ausrüstung** (nur mit Keller): 9 Artikel mit Icons, Seltenheit, Gewicht, Preis in
   NXC zum Tageskurs (≈ €), Mengen ±, Warenkorb mit Summe/Gewicht/Wallet, Versand **Standard** (1–2 Tage, 08–18 Uhr)
   oder **Express** (3–5 Std., +25 %).
2. **Bezahlen** mit NXC aus dem Wallet (Protokoll, leicht mehr Ermittlungsdruck). Höchstens 4 offene Sendungen.
3. **Lieferstatus** im selben Reiter: Bezahlt → Versandt (nach 30 Min.) → In der Paketstation → Abgeholt, mit
   voraussichtlicher Zustellzeit.
4. Zustellung in ein freies **Fach (1–24)** mit vierstelligem **Abholcode**: Meldung, Mail im NexOS-Posteingang,
   Display der Station, **GPS-Ziel** „Paketstation“ (Taste N).
5. **PaketBox 24/7** an der Gewerbestraße (Nordrand des Parks, wenige hundert Meter östlich der Firma): **E** am
   Terminal → Panel mit abholbereiten Sendungen und freier Tragfähigkeit → „Code eingeben – Fach öffnen“, die Fachtür
   klappt auf.
6. Inhalt kommt **ins Inventar** – Taschen zuerst (wird automatisch umgehängt, wenn noch keine getragen wird), dann
   leichte Gegenstände. Was nicht mehr passt, bleibt im Fach. Abholfrist 3 Tage, danach Rücksendung ohne Erstattung.

**Anbindung N1:** Die umgehängte Tasche vergrößert jetzt auch die Einbruchstasche in Kundengebäuden
(Umhängetasche +1 Platz/+3 kg, Rucksack +3 Plätze/+8 kg).

**Korrektur aus W1:** Der Hehlerverkauf im Inventar hat NXC doppelt gutgeschrieben (`bookLedger` bucht das Wallet
bereits selbst). Behoben, der Test prüft jetzt den genauen Betrag.

**Geprüft:** `npm test` 188/188 (11 neu), Typprüfung `src` fehlerfrei. Im Browser (Test-Port, Test-Spielstand):
alter Spielstand ohne `gearShop` lädt; Warenkorb mit 5 Artikeln bestellt (Wallet −4,92 NXC); Zeit vorgespult →
Fach 10, Code, Mail, GPS-Ziel; an der Station Panel geöffnet, Fach geöffnet (Tür klappt auf, Display aktualisiert),
alle 5 Artikel im Inventar. Keine Konsolenfehler.

## W3 – Ergebnis (24.11.2026)

**Neu:** `src/data/residential.ts` (fester Lageplan: 46 Häuser, 84 Wohnungen, 678 Fenster mit Raumzuordnung, Zäune,
Hecken, Autos, Bäume, Wege, Grünhöfe), `src/systems/residential/schedule.ts` (Profile und Tagesablauf der Bewohner,
Licht je Raum), `src/world/rooms/residential.ts` (3D-Siedlung, Fensterlicht, Klingelschilder), `tests/residential.test.ts`
(5 Tests).

**Geändert:** `data/city.ts` (Straße „Am Rosenhang“ bei z = 234, Viertel `siedlung`, neue Blockreihe: Park ·
3 × Siedlung · Wohnviertel; bestehende Blöcke unverändert), `world/outdoor.ts` (Kollision, Viertelname),
`world/streetFurniture.ts` (Autos der Siedlung, Zufahrten frei von Straßenmöbeln, Straßenbäume), `rooms/streetscape.ts`
(Gartenbäume), `ui/NavHud.ts` (Stadtplan), `World.ts`, `world/crowd.ts` (Passanten erscheinen nur auf Gehwegen in
Reichweite – mit der größeren Stadt schlug das Auslosen sonst gelegentlich fehl), `shared/data/world.json` und
`godot/data/world.json` neu exportiert.

**Siedlung „Rosenhang“** (nördlich des Nordrings, zwischen Hafenstraße und Bahnhofstraße):
- **Block West – Einfamilienhäuser** (20): zwei Geschosse, Satteldach mit Schornstein, Zufahrt mit Auto, teils Garage
  mit Sektionaltor, Gartenhaus, Terrasse, Lattenzaun/Hecke/Gartenmauer zur Straße.
- **Block Mitte – Reihenhäuser** (20 in Zeilen zu 5): gemeinsames Dach mit Brandwand-Graten, gespiegelte Grundrisse,
  schmale Gärten, Stellplätze am Zeilenende; an den Querseiten Einfamilienhäuser.
- **Block Ost – Mehrfamilienhäuser** (6 mit je 6–8 Wohnungen): Flachdach mit Attika, Balkone zum Hof, Treppenhaus-
  fenster, Müllplatz, Parkplatz mit Autos.
- Jedes Grundstück: Vorgarten zur Straße, Garten nach hinten mit Sichtschutzzaun und **Gartentor zum Grünhof**
  (Hintereingang). Jeder Block hat in der Mitte einen **Grünhof** mit Rundweg, Spielplatz (Sandkasten, Schaukel,
  Rutsche), Bänken und Bäumen, erreichbar über einen Fußweg von der Südseite.
- Haus- und Terrassentüren, Vordächer mit Leuchten (nachts an), Klingeltableaus, Briefkästen, Mülltonnen (grau,
  blau, braun), Fensterrahmen mit Sprossen und Fensterbänken, Büsche am Haus.
- Straßenlaternen, Gehwege, Straßenmöbel, Verkehr, Passanten und GPS kommen automatisch über das Straßennetz.

**Fenster hell/dunkel:** Jede Wohnung hat ein Profil (Familie, Paar, Single, Student/in, Rentner/in, Schichtarbeit)
mit Aufstehen, Arbeit, Einkauf, Kochen, Fernsehen, Computer, Schlafen, Nachteule, Wochenende und Urlaub. Daraus leuchtet
jedes Fenster nach Raum (Wohnzimmer beim Fernsehen bläulich flackernd, Küche beim Kochen, Bad nachts kurz, Treppenhaus
mit Zeitschaltlicht). Vor erleuchteten Erdgeschossfenstern liegt ein warmer Lichtschein auf dem Boden. Tagsüber
spiegeln die Scheiben dunkel.

**Klingelschild (E)** an jeder Haustür: Namen je Wohnung, Haustyp, Zahl der erleuchteten Fenster. **Klingeln (F)**:
Antwort je nach Tagesablauf (wer zu Hause ist, was er gerade tut; nachts schläft man oder ist verärgert).

**Geprüft:** `npm test` 193/193 (5 neu: Straßennetz, Lageplan ohne Überschneidungen, Fenster auf den Fassaden,
Begehbarkeit von Wegen/Gartentoren/Fußwegen, Tagesablauf). Typprüfung `src` fehlerfrei. Im Browser (Test-Port): Siedlung
bei Tag und Nacht (Reihenhäuser, Mehrfamilienhäuser, Übersicht von oben), Klingelschild „Nordring 102 · Becker“ mit
2 erleuchteten Fenstern, Klingeln („Becker (Paar) sitzt am Computer“). Siedlung ≈ 157.000 Dreiecke in 151 Meshes.

**Offen für W4/W5:** Durch die Fenster sieht man noch keine Räume (Scheiben sind beleuchtete Flächen, keine Durchsicht).
Innenräume, sichtbare Bewohner und Bewegung hinter den Fenstern folgen in W4 und W5 auf Basis derselben Fenster- und
Raumdaten.

## W4 – Ergebnis (24.11.2026)

**Neu:** `src/systems/residential/interior.ts` (Einrichtung je Raum nach Profil, Platzierung, durchsuchbare Behälter),
`src/world/rooms/residentialInterior.ts` (Geometrie der Innenräume), `tests/interior.test.ts` (4 Tests).

**Geändert:** `data/residential.ts` (Grundrisse: Räume je Geschoss und Wohnung, Innentüren als aufspannender Baum,
Treppen; Fenster werden dem Raum zugeordnet, in dem sie liegen), `world/rooms/residential.ts` (Außenwände 30 cm dick
mit echten Fensteröffnungen und Laibungen, Decke unter dem Dach, Laden der Innenräume nach Entfernung, Licht und
Bildschirme je Raum).

**Grundrisse:** Einfamilienhaus – EG Flur mit Treppe, Abstellraum, Küche, Wohnzimmer zum Garten (Terrassentür); OG
Flur, Bad, Arbeitszimmer, Schlaf- und Kinderzimmer. Reihenhaus – EG Flur mit Treppe, Küche, Wohnzimmer; OG Flur, Bad,
Arbeitszimmer, Schlaf- und Kinderzimmer. Mehrfamilienhaus – je Geschoss Treppenhaus (Haus- und Hoftür) und zwei
Wohnungen mit Flur, Abstellraum, Bad, Küche, Wohn-, Schlaf- und Arbeitszimmer. Alle Räume über Innentüren erreichbar.

**Einrichtung (je Wohnung anders):** Möbel nach Raumart und Profil (Wohlstand, Haushaltsgröße, Fernsehen, Computer,
Student/in, Kinder): Sofa, Sessel, TV-Board mit Fernseher, Spielkonsole, Regale mit Büchern, Sideboard, Esstisch mit
Stühlen, Teppiche, Pflanzen, Stehlampe, Bilder; Doppel-/Einzelbett, Matratze, Nachttische, Kleiderschrank, Kommode,
Spielzeugkiste und Kinderschreibtisch; Küchenzeile mit Kühlschrank, Spüle, Herd, Unter- und Oberschränken; Badewanne
oder Dusche, WC, Waschtisch mit Spiegel, Waschmaschine; Schreibtisch mit Bürostuhl, Monitor(en), PC, Laptop; Schuhschrank,
Garderobe, Spiegel; Lagerregale, Umzugskartons, Staubsauger. Farben, Holzarten, Böden (Holz, Laminat, Fliesen, Teppich)
und Wandfarben je Wohnung und Raum. Möbel stehen an Wänden, Innentüren, Haustür, Treppen und Treppenloch bleiben frei,
vor Fenstern stehen nur niedrige Möbel.

**Durchsuchbare Behälter (für W6/W7):** Nachttisch, Kommode, Kleiderschrank, Schreibtisch, Küchenschublade, TV-Schrank,
Regal, Sideboard, Badschrank, Schuhschrank, Umzugskarton, Spielzeugkiste sowie die Geräte Laptop, PC, Fernseher,
Spielkonsole – 12–27 je Wohnung, siedlungsweit z. B. 34 Laptops, 50 PCs, 72 Fernseher, 25 Konsolen.

**Darstellung:** Innenräume werden nur in Spielernähe aufgebaut (bis 38 m, höchstens 8 Häuser, ein Haus je 0,35 s;
großes Mehrfamilienhaus ≈ 23 ms, ≈ 45.000 Dreiecke). Dann wird die undurchsichtige Scheibe durch Glas ersetzt – man sieht
hinein. Licht ohne Echtzeit-Lichtquellen: Räume wechseln zwischen „Licht an“ (warm), „Tageslicht“, „dunkel“ und
„Fernsehlicht“ (bläulich flackernd) nach dem Tagesablauf; Fernseher und Monitore leuchten, wenn sie laufen.

**Geprüft:** `npm test` 197/197 (4 neu: Grundrisse ohne Überschneidung und vollständig erreichbar, Räume je Wohnung,
Fensterzuordnung, Möbel im Raum ohne Überschneidung, Türen/Treppen frei, Behälter je Wohnung, keine zwei Wohnungen
gleich, Profil wirkt). Im Browser (Test-Port): Blick durch Fenster in beleuchtete Küche, Wohnzimmer von innen bei Nacht
und bei Tag (Esstisch, Teppich, Bild, Sofa, Leuchte), Arbeitszimmer mit eingeschaltetem Monitor, Mehrfamilienhaus von der
Straße mit erleuchteten Wohnungen hinter den Scheiben.

**Hinweise für W5/W6:** Innenräume haben noch keine Kollision und sind nicht betretbar (Türen geschlossen) – das kommt mit
dem Einbruch (W6). Die Möbelflächen (`footprint`) sind dafür vorbereitet. Das Klingelschild lässt sich derzeit auch durch
die Hauswand hindurch anvisieren; beim Betreten der Häuser (W6) wird das abgeschirmt.

## W5 – Ergebnis (24.11.2026)

**Neu:** `src/systems/residents/residents.ts` (eigenes NPC-System: Bewohner je Wohnung, Plätze nach Tagesablauf, Wege
durch die Wohnung), `src/world/rooms/residents.ts` (sichtbare Bewohner, Kommen/Gehen, Spielplätze, Raumleuchten,
Geräuschpegel), `tests/residents.test.ts` (3 Tests).

**Geändert:** `World.ts` (Bewohner-Modul), `systems/audio/AudioSystem.ts` (Wohnungsgeräusche: Fernseher-Gemurmel und
gedämpfte Musik durch die Wände), `core/Game.ts` (Pegel an die Klangkulisse).

**Bewohner:** 84 Wohnungen mit Personen nach Profil – Familien mit Kindern, Paare, Singles, Studierenden-WGs,
Rentnerinnen und Rentner, Schichtarbeitende; jede Person mit Vorname (je Haushalt eindeutig), Nachname vom
Klingelschild, Rolle und eigenem Aussehen.

**Tagesablauf → Platz in der Wohnung (jede Spielminute):**
- schläft: im eigenen Bett (Doppelbett: zwei Seiten; Kinder im Kinderzimmer; sonst Sofa oder Isomatte)
- schaut Fernsehen: auf dem Sofa (bis zu drei Plätze), bläuliches Fernsehlicht
- sitzt am Computer: auf dem Bürostuhl am Schreibtisch, Monitor an; Mitbewohner sitzen derweil im Wohnzimmer
- kocht: am Herd (andere am Esstisch, teils mit Kaffee)
- morgens/abends im Bad am Waschtisch; Kinder machen Hausaufgaben oder spielen im Kinderzimmer
- sonst: im Aufenthaltsraum stehen oder umhergehen (mit Handy, Kaffee, telefonieren, umschauen)
- nicht zu Hause (Arbeit, Einkauf, Urlaub)

**Darstellung:** In Häusern mit geladenem Innenraum (W4) erscheinen bis zu 14 Bewohner als animierte Figuren (die
nächsten zuerst). Wechselt der Platz, gehen sie über Innentüren und – im Einfamilien-/Reihenhaus – über die Treppe
dorthin; Schlafende liegen im Bett. Drei Innenraum-Leuchten (fester Satz) wandern in beleuchtete Räume mit
Bewohnern; sie lassen die Figuren hinter den Fenstern sichtbar werden und werfen Licht nach draußen.

**Stadtteil-Leben:** Wer morgens zur Arbeit geht, läuft zur Wohnungs-/Haustür, durch den Vorgarten auf den Gehweg und
die Straße entlang; Heimkehrende kommen die Straße entlang und gehen ins Haus. Nachmittags (14–19 Uhr, Familien zu
Hause) spielen Kinder auf den Spielplätzen der Grünhöfe, ein Elternteil sitzt auf der Bank. Dazu kommen wie überall
in der Stadt Passanten und Verkehr auf den Straßen der Siedlung.

**Geräusche:** Fernseher und Musik aus Wohnungen in der Nähe (leise, durch die Wand gedämpft, lauter im Haus),
gelegentliches Geschirrklappern aus Küchen, in denen gekocht wird.

**Geprüft:** `npm test` 200/200 (3 neu: Personen nach Profil und eindeutige Vornamen; Plätze in der eigenen Wohnung,
nicht in Möbeln, Liegen/Sitzen/Stehen passend zur Tätigkeit, getrennte Schlafplätze; Wege über Türen und Treppe enden
am Ziel). Im Browser (Test-Port): 14 Bewohner in der Nähe auf ihren Plätzen, Familie Lehmann zu dritt vor dem
Fernseher, Ehepaar im Doppelbett, Morgen 7:00–8:40 – Bewohner verlassen nach und nach das Haus. Gefunden und behoben:
doppelte Vornamen in einem Haushalt, zwei Erwachsene auf derselben Einzelmatratze.

**Hinweise:** Figuren nutzen die vorhandenen Passanten-Modelle (Liegen = gedrehte Stehpose). Mit dem Auto fahren
Bewohner nicht selbst los (der Verkehr der Stadt fährt durch die Siedlung). Die Aufmerksamkeit (`alert`) und die
Reaktion auf Geräusche kommen mit W6.

## W6 – Ergebnis (24.11.2026)

**Neu:** `src/types/homes.ts`, `src/systems/residential/burglary.ts` (Zugänge, Einstieg, Durchsuchen, Geräte, Entdeckung,
Verlassen, Festnahme, `processHomes` in der Simulationskette), `…/noise.ts` (Geräuschsystem), `…/loot.ts` (Beutetabellen
je Behälter), `src/world/rooms/homeBreakIn.ts` + `.css` (Planung, Schloss-Minispiel, begehbares Haus, Durchsuchen,
Bewohner-Reaktion, HUD), `tests/burglary.test.ts` (7 Tests).

**Geändert:** `gameStore.ts` (Bereich `homes`), `simulation.ts`, `PlayerController.ts` (`frozen`, `groundAt` – Bodenhöhe
für Obergeschosse/Treppen, Stufen bis 45 cm), `CollisionWorld.ts` (`findStatic`, `remove`), `data/inventoryItems.ts`
(Flachbildfernseher, PC-Gehäuse), `rooms/residential.ts` (Raumlicht erzwingen, Innenraum neu aufbauen/sofort laden,
Hauswände als Sichtsperre für Interaktionen, Klingelschild nachts durch „Einbruch planen“ ersetzt),
`rooms/residents.ts` (Plätze vorgeben, Wohnung bevorzugen, Lage abfragen), `World.ts`, `save.schema.json`.

**Ablauf:**
1. **Wohnung auswählen/beobachten:** Nachts (22–5 Uhr) mit Keller zeigt die Haustür „Einbruch planen“, die Terrassen-/
   Hoftür „… untersuchen“, ein gekipptes Erdgeschossfenster „Fenster untersuchen“. Das Fenster zeigt Bewohner, was man
   sieht (Licht in welchen Räumen, Fernseher), Notizbuch („Beobachtung notieren“), Ausrüstung (Handschuhe, leise
   Schuhe, Lampe, freie Tragkraft) und Zugänge mit Chance, Lärm und Werkzeug. Im Mehrfamilienhaus wählt man die Wohnung.
2. **Zugang:** Haustür (Dietrich, laut), Terrassen-/Hoftür (Dietrich, leiser, bessere Chance), gekipptes Fenster
   (Fensterkeil, leise – nur in manchen Nächten). Nach einem Einbruch neue Schlösser (−20 %), je Fehlversuch −10 %,
   nach drei Fehlversuchen klemmt das Schloss für die Nacht.
3. **Schloss-Minispiel:** Stifte nacheinander setzen – Linksklick/Leertaste, wenn die Markierung im grünen Bereich ist;
   daneben = Stift fällt zurück und es klappert (Lärm). Die Güte geht in die Chance ein – auch gutes Knacken gelingt
   nicht immer.
4. **Im Haus:** Wände, Innentüren, Möbel und Treppengeländer als Kollision je Geschoss, Treppen begehbar; im
   Mehrfamilienhaus nur die eigene Wohnungstür offen. **E** durchsucht Möbel (2,5–5 s mit Fortschritt, Abbruch beim
   Weggehen) bzw. packt Geräte ein (Laptop, PC, Fernseher, Konsole – das Gerät verschwindet aus der Wohnung).
   **C** duckt (leiser, schwerer zu sehen, langsamer).
5. **Beute:** je Behälter eigene Tabelle (Nachttisch, Kommode, Kleiderschrank, Schreibtisch, Küchenschublade,
   TV-Schrank, Regal, Sideboard, Badschrank, Schuhschrank, Karton, Spielzeugkiste) – viele Nieten, Wohlstand bringt
   mehr Bargeld und Schmuck. Funde gehen als Diebesgut ins Inventar (Gewichtsgrenze; zu Schweres bleibt liegen).
   Durchsuchte Behälter sind 14 Tage leer, Geräte werden nach 10 Tagen ersetzt.
6. **Verlassen:** durch eine Tür (bzw. „Durch das Fenster hinaus“) – Zusammenfassung; ohne Handschuhe bleiben
   Fingerabdrücke (mehr Fahndung).

**Geräuschsystem:** Schritte, Rennen, Türen/Schloss/Fenster, Schubladen, Schranktüren, Aufheben, Gerät abbauen,
Fallenlassen (Gegenstand ablegen) und Umstoßen (beim Rennen gegen Möbel) mit Stärke und Reichweite. Leise Sneaker
halbieren Schritte, Ducken dämpft. Bewohner hören gedämpft (Entfernung, −45 % je Wand, −60 % je Geschossdecke);
Unruhe sammelt sich und klingt ab. Schlafende wachen nach ihrer Aufmerksamkeit auf (Licht geht an), Wache sehen
nach (gehen zur Geräuschquelle, Licht an). Wer dich sieht (Sichtweite: Raumlicht, Taschenlampe, Ducken), ruft die
Polizei: Fahndung steigt, Polizei kommt in 5–10 Spielminuten – wer dann noch im Haus ist, wird festgenommen
(Strafe, Diebesgut beschlagnahmt, Observation, Strafbefehl). Dezente **Lautstärke-Anzeige** mit Spitzenwert und
Lage („Alle schlafen“, „Jemand ist aufgewacht …“, „Jemand kommt nachsehen!“, Polizei-Countdown).

**Geprüft:** `npm test` 207/207 (7 neu: Geräuschregeln, Beuteverteilung, Voraussetzungen/Zugänge/gekippte Fenster,
Schloss-Güte und Klemmen, Durchsuchen/Nachfüllen/Gerät, Entdeckung→Festnahme, Handschuhe vs. Fahndung, Speichern/
Laden, Kern-Freigabe). Im Browser (Test-Port): Planung an der Haustür (Familie Lange, Chancen, Ausrüstung), Minispiel
(Fehlgriff = Lärm 0,45; zwei gescheiterte, ein gelungener Versuch), mit W-Taste über die Stufe ins Wohnzimmer,
vier Behälter durchsucht (Festplatte, Smartphone, Kopfhörer), Lärm weckt das Ehepaar im Obergeschoss, beide kommen
nachsehen, David Neumann entdeckt den Spieler, Polizei 10 Min. → Festnahme (5.353 € Strafe, Beute weg, Observation,
Mail, zurück an der Firma). Gefunden und behoben: Einbruch endete sofort, weil man beim Öffnen noch vor der Tür steht.

**Hinweise:** Die Datenträger-Analyse (USB-Stick, Festplatte, Smartphone, Laptop, PC) folgt in W7 – die Funde tragen
dafür bereits einen Zufallswert. Bewohner verfolgen den Spieler nicht nach draußen. Sichtprüfung ohne Wände-Raycast
(gleicher Raum oder sehr nah, gleiches Geschoss).

## W7 – Ergebnis (24.11.2026)

**Neu:** `src/systems/residential/dataCarrier.ts` (Inhalte, Analyse, Wallet-Übertragung, Ersatzschlüssel-Hinweise),
`src/ui/os/dataApp.ts` (NexOS-App „Datenträger-Analyse“), `tests/datacarrier.test.ts` (3 Tests).

**Geändert:** `ui/os/apps.ts` (App eingetragen, Zähler für ununtersuchte Datenträger), `types/homes.ts` + `gameStore.ts`
(`homes.keys`), `systems/residential/burglary.ts` (Zugang „Ersatzschlüssel“), `world/rooms/homeBreakIn.ts`
(„Mit Ersatzschlüssel öffnen“), `data/inventoryItems.ts` (Tablet untersuchbar).

**Datenträger-Analyse am eigenen PC** (NexOS am Arbeitsplatz): USB-Sticks, SD-Karten, externe Festplatten,
Smartphones, Tablets, Laptops, Gaming-Laptops und PC-Gehäuse aus dem Inventar anschließen, analysieren (4–8 s), Ergebnis:
- **Krypto-Wallet** (fiktive Währung NXC) – selten (1–8 % je Art), Werte meist 0,4–5 NXC, manchmal 5–40, selten
  40–260 NXC; Übertragung ins Keller-Wallet einmalig (leicht mehr Ermittlungsdruck).
- **Hinweis** – eine Notiz zu einem Ersatzschlüssel einer Wohnung der Siedlung → ins Notizbuch, neuer Zugang
  „Ersatzschlüssel“ (leise, sicher, ohne Werkzeug) bis zum nächsten Einbruch dort.
- **Fotos, Dokumente, private Dateien** (Dateiliste), **uninteressant**, **leer**, **beschädigt** bzw. bei Handys
  und Tablets **gesperrt**.
Der Inhalt steht mit dem Fund fest (kein Neuwürfeln), Ergebnis und Übertragung werden am Gegenstand gespeichert. Verkauf
weiter über das Inventar (Hehler).

**Geprüft:** `npm test` 210/210 (3 neu: Wahrscheinlichkeiten und Wallet-Verteilung, Analyse/Übertragung nur mit Keller
und genau einmal, Hinweis → Zugang „Ersatzschlüssel“ → gelöscht nach dem Einbruch). Im Browser (Test-Port): NexOS →
Datenträger-Analyse, USB-Stick analysiert (Wallet 2,52 NXC ≈ 140 €) und übertragen (Wallet 34,05 → 36,57 NXC,
Protokoll), externe Festplatte mit Ersatzschlüssel-Hinweis (Nordring 134, EG rechts) ins Notizbuch übernommen.

---

## Gesamtergebnis der Erweiterung W (W1–W7)

**Neuer Spielablauf:** Kellerrechner → Schattenmarkt → *Ausrüstung* bestellen (Dietrich, Fensterkeil, Handschuhe,
leise Sneaker, Taschenlampe/Kopflampe, Umhängetasche/Rucksack) → Lieferung an die **Paketstation** an der Gewerbestraße
(Fach, Code, Mail, GPS) → abholen ins **Inventar** (I, Gewicht, Schnellzugriff 1–5) → nachts in die **Wohnsiedlung
Rosenhang** (Am Rosenhang, nördlich des Nordrings) → Häuser beobachten: Licht in welchen Räumen, Fernseher, Bewohner
hinter den Fenstern, Klingelschild, Notizbuch → **Einbruch** über Haustür, Terrassen-/Hoftür, gekipptes Fenster oder
Ersatzschlüssel, Schloss-Minispiel → im Haus leise bleiben (Geräuschsystem, Bewohner wachen auf und sehen nach) →
Möbel durchsuchen und Geräte einpacken (Zufallsfunde, viele Nieten) → hinaus, bevor jemand die Polizei ruft → zu Hause
am PC **Datenträger analysieren** (seltene Wallets, Hinweise) → Beute über den Hehler verkaufen.

**Siedlung als Stadtteil:** 46 Häuser, 84 Wohnungen mit eigener Einrichtung und eigenen Bewohnern, die tagsüber zur
Arbeit gehen, einkaufen und heimkommen, abends fernsehen, kochen, am Computer sitzen und nachts schlafen; Kinder auf
den Spielplätzen; Passanten und Verkehr wie in der übrigen Stadt; Fensterlicht, Fernsehflackern und Geräusche aus
den Wohnungen.

**Tests gesamt:** 210 (davon 43 neu in W1–W7). **Bekannt und vorbestehend:** `tsc -p tsconfig.node.json` meldet in
`tests/map-projection.test.ts` ein fehlendes `handbrake` (seit Commit 157d9b9) – dadurch stoppt `npm run build` vor
dem Vite-Build; `vite build` selbst läuft fehlerfrei.
