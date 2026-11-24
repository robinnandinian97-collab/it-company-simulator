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
| W2 Darknet-Ausrüstung & Paketstation | offen |
| W3 Wohnsiedlung außen | offen |
| W4 Wohnungen innen | offen |
| W5 Bewohner-NPC-System | offen |
| W6 Einbruch & Geräuschsystem | offen |
| W7 Loot, Datenträger-Analyse, Abschluss | offen |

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
