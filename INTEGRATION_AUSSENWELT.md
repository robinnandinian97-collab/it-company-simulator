# Integration der Außenwelt in das Hauptspiel

_Stand: 20.11.2026 · Analyse und Plan · noch keine Codeänderung_

Ziel: **eine** Anwendung und **eine** zusammenhängende Spielwelt. Basis ist das bestehende Three.js-Hauptspiel
(Büro, First Person, alle Mechaniken). Die in Godot entwickelte Außenwelt wird Teil davon. Godot wird nicht mehr als
eigenes Spiel gestartet.

---

## 1. Ist-Zustand (Analyse)

### 1.1 Die EXE heute

Der Windows-Release aus Phase 11 (`npm run release:win`) startet **drei** Programme:

| Teil | Was | Fenster |
|---|---|---|
| Launcher (`IT-Company-Simulator.exe`) | kleines Godot-Projekt `desktop/launcher/` | Startfenster, schließt sich danach |
| Spielkern (`app/node/node.exe` + `app/core/`) | Node, Spielstand-Datei, Spieluhr, WebSocket | unsichtbar |
| **Hauptspiel** (`app/ui/`) | die komplette Vite/Three.js-Web-Version im Client-Modus | **Edge-App-Fenster** |
| **Außenwelt** (`app/welt/welt.exe`) | Godot-Welt | **zweites Fenster** ← das ist das Problem |

Das Hauptspiel in der EXE ist also bereits die ursprüngliche Web-Version (Büro, First Person, Menüs). Das zweite
Fenster entsteht nur, weil der Launcher zusätzlich `welt.exe` startet (`desktop/launcher/launcher.gd`, Zeile ~509).
In `%LOCALAPPDATA%\Programs` ist keine Installation vorhanden – vermutlich wird der Release-Ordner „ohne
Installation“ gestartet. Für den Plan spielt das keine Rolle.

### 1.2 3D-Engine des Hauptspiels

- **Three.js 0.170**, prozedural gebaute Welt (`src/world`, ~11.500 Zeilen), keine externen Modelle.
- Spieler: `src/player/PlayerController.ts` – First Person, WASD/Maus, Springen, Kopfwippen, **eine**
  `PerspectiveCamera` (Sichtweite 45–120 m, Nebel für Innenräume abgestimmt).
- Kollision: `src/physics/CollisionWorld.ts` – Kreis gegen achsenparallele Boxen in der XZ-Ebene, keine
  Physik-Bibliothek.
- Außenbereich heute: Vorplatz, Gehweg mit Passanten (`rooms/street.ts`), Firmenparkplatz mit Fahrzeugen
  (`rooms/field.ts`) – **eingezäunt durch Hecken-Kollider und eine gemalte Skyline-Kulisse**.
- Fahren heute: kinematisch auf dem Parkplatz, Kamera im Fahrersitz (First Person). Fahrten zum Kunden sind ein
  **Zeitsprung mit Teleport** (`travel`) zu Kundenstandorten, die weit weg gebaut sind (`rooms/sites.ts`,
  `SITE_ORIGIN`). Im Client-Modus ist `travel` gesperrt (Hinweis „in Godot fahren“).

### 1.3 Godot-Außenwelt

- `godot/scripts/world/` – 6.700 Zeilen GDScript, **alles zur Laufzeit aus Daten gebaut**, keine Modelldateien.
- Die Daten stammen aus **TypeScript**: `src/data/building.ts`, `src/data/city.ts`, `src/data/traffic.ts` →
  `shared/data/world.json`. Straßengraph, 117 Stadtgebäude, Kundengrundstücke, Bäume, Laternen, Schilder, 76
  Fahrspuren, Abbiegewege, Vorfahrt, 20 Ampeln und Routenberechnung (`routePath`) existieren also schon im
  Hauptprojekt.
- **Gleiches Koordinatensystem:** Das Firmengebäude in Godot ist 1:1 nach dem Grundriss der Web-Version gebaut
  (z. B. Firmenparkplatz x 9,6–24 / z ≈ −1,8 in beiden). Die Stadt passt ohne Umrechnung um das bestehende Büro.
- Nur in Godot vorhanden (Logik in GDScript): Fahrphysik (`vehicle.gd`), KI-Verkehr (`traffic.gd`), GPS/Minikarte/
  Navigation, Haustür und Kundendialog (`customer_site.gd`, `visit_dialog.gd`), begehbarer Transporter-Laderaum
  (`van_workshop.gd`), Tageszeit (`atmosphere.gd`). Die zugehörigen **Spielregeln liegen bereits im Kern**
  (`departVehicle`, `arriveVehicle`, `parkVehicle`, Besuch/Gerät in `fieldservice.ts`).

---

## 2. Integrationsmethode

### 2.1 Geprüft: Export als GLB/glTF

Technisch möglich: Ein Godot-Skript könnte die Welt headless aufbauen und mit `GLTFDocument` als `.glb` speichern;
Three.js lädt das mit `GLTFLoader`. **Empfehlung: nicht verwenden**, weil:

| Problem | Folge |
|---|---|
| Materialien nutzen **Welt-Triplanar-Mapping** mit zur Laufzeit erzeugten Rauschtexturen; die Meshes haben **keine UVs** | im GLB untexturiert bzw. verzerrt – Optik müsste in Three.js ohnehin neu gemacht werden |
| Kollision wird nicht exportiert | Three.js braucht trotzdem eigene Kollider aus den Daten |
| Bäume/Laternen/Verkehr sind MultiMesh, Türen/Ampeln/Fahrzeuge sind Skripte | nur statische Teile kämen an, die gesamte Logik nicht |
| Jede Änderung an der Stadt | Godot starten, neu exportieren, Datei einchecken (zweite Quelle) |

### 2.2 Geprüft: Godot als Web-Export im selben Fenster

Godot kann nach WebAssembly exportieren und im Spiel als eingebettete Ansicht laufen. **Verworfen:** zwei Engines und
zwei 3D-Kontexte gleichzeitig, ~40 MB WASM, nur der schwächere „Compatibility“-Renderer, zwei Spielerfiguren und eine
harte Naht an der Eingangstür (Wechsel der Engine). Das ist keine zusammenhängende Welt.

### 2.3 Empfohlen: Außenwelt aus den gemeinsamen Weltdaten in Three.js aufbauen

- Three.js baut Stadt, Straßen, Gebäude, Kundengrundstücke, Bäume, Laternen und Schilder **aus denselben
  TypeScript-Daten**, aus denen auch Godot baut (`src/data/city.ts`, `traffic.ts`, `building.ts`). Die Umgebung
  (Stadtplan, Grundstücke, Straßennetz, Verkehrsregeln, Routen) wird damit **vollständig wiederverwendet**, nicht
  neu erfunden.
- Die GDScript-Logik (Fahrzeug, Verkehr, GPS, Haustür) wird **Modul für Modul nach TypeScript übertragen**, mit
  denselben Parametern und Abläufen. Die Godot-Tests (z. B. Verkehr ohne Überschneidung, Bremsweg, Routenlänge)
  dienen als Abnahmekriterien.
- Gestaltung (Fassaden, Materialien) orientiert sich an der Godot-Welt, nutzt aber die vorhandene Three.js-
  Texturbibliothek (`src/world/textures.ts`, `materials.ts`).
- Keine neuen npm-Abhängigkeiten (keine Physik-Engine nötig – Godots Verkehr ist ebenfalls kinematisch).

---

## 3. Konflikte und Lösungen

| Bereich | Konflikt | Lösung |
|---|---|---|
| Spieler | Nur ein PlayerController, First Person | bleibt unverändert die einzige Spielfigur zu Fuß – draußen wie drinnen |
| Kamera | Eine Kamera, Sichtweite/Nebel für Innenräume | neue **Fahrzeugkamera** (Verfolger + Maus-Orbit), aktiv **nur** während der Fahrt; beim Aussteigen zurück zur Spielerkamera. Sichtweite/Nebel je nach Innen/Außen über das vorhandene Grafikprofil |
| Kollision | Lineare Liste, nur Boxen | Stadtgebäude sind achsenparallel → Boxen passen. Neu: Raster-Index für Hunderte Kollider; Fahrzeug als gedrehtes Rechteck gegen Boxen |
| Fahrzeug | Heute kinematisch, Sitzkamera, nur Parkplatz | Fahrmodell mit Werten aus `vehicle.gd` (≈ 60 km/h, Bremsweg, Lenkung), Third-Person-Kamera, Aussteigen an freier Stelle neben der Fahrertür, Fahrzeug bleibt stehen (`parkVehicle`) |
| Abgrenzung | Hecken-Kollider und Skyline-Kulisse sperren den Parkplatz ab | entfernen, Einfahrt zur Gewerbestraße öffnen (wie in Godot) |
| Kundenstandorte | Innenräume stehen weit weg und werden per Teleport erreicht | Grundstück mit Gebäude und Haustür in der Stadt; durch die Tür kurzer Übergang in den **bestehenden** Innenraum (alle Stationen, Diagnose, Bericht bleiben), beim Hinausgehen zurück vor die Tür |
| Fahrt mit Zeitsprung | `travel` | in der Welt ersetzt durch echtes Fahren mit `departVehicle`/`arriveVehicle` (wie in Godot). Die Funktion bleibt im Code (alte Spielstände, Tests) |
| Spielkern / Client-Modus | Godot war ein zweiter Client | entfällt; Kern, Spielstand-Datei und Uhr bleiben, Uhr läuft weiter über die Oberfläche |
| Leistung | Stadt (117 Gebäude, 70 Fahrzeuge) auf integrierter Grafik | statisches Batching je Material (`staticBatch.ts`), InstancedMesh für Bäume/Laternen/Verkehr, Stadt drinnen ausgeblendet bzw. nur nah gezeichnet |
| Spielstände | Spielerposition kann jetzt draußen liegen | wird schon gespeichert; Fahrzeug-Parkpositionen aus Godot sind ab jetzt auch im Hauptspiel gültig (behebt Punkt „außerhalb der Karte“ aus Phase 5) |

---

## 4. Umsetzungsschritte

Jeder Schritt ist einzeln spielbar und wird erst nach deiner Freigabe begonnen. Bestehende Funktionen bleiben
erhalten; Tests (`npm test`) und Build laufen nach jedem Schritt.

| Schritt | Inhalt | Abnahme |
|---|---|---|
| **A1 · Stadt begehbar** | Stadt aus den Weltdaten in Three.js (Straßen, Gehwege, Gebäude, Grundstücke, Bäume, Laternen, Schilder), Kulissen und Sperren entfernen, Kollision mit Raster-Index, Sichtweite/Nebel außen | aus dem Büro durch die Eingangstür auf die Straße gehen (First Person), Stadtgebäude blockieren, flüssig auf deinem PC |
| **A2 · Fahren mit Third Person** | Fahrmodell, Verfolgerkamera mit Maus-Orbit, Ein-/Aussteigen, Parkposition im Kern | einsteigen → Kamera hinter dem Fahrzeug; aussteigen → First Person neben dem Fahrzeug, Fahrzeug bleibt stehen |
| **A3 · Navigation und Aufträge** | GPS-Route, Routenband, Minikarte (M), Abfahrt/Ankunft beim Kunden statt Zeitsprung | Auftrag annehmen → zum Kunden fahren → Ankunft und Arbeitszeit im Kern |
| **A4 · Kundenbesuch** | Haustür, Klingeln, Kundendialog, Übergang in den bestehenden Innenraum, Gerät entgegennehmen, Laderaum des Transporters | kompletter Außendienstauftrag zu Fuß beim Kunden, zurück zum Fahrzeug, zurück ins Büro |
| **A5 · KI-Verkehr** | `traffic.gd` → TypeScript (Spuren, Ampeln, Vorfahrt, Ausweichen), Passanten auf Gehwegen | Verkehrstest wie in Godot (keine Überschneidung, kein Rotlichtverstoß) |
| **A6 · Atmosphäre** | Tageszeit/Licht außen nach Spieluhr, Grafikstufen für die Stadt | Tag/Nacht sichtbar, Leistung in allen Stufen gemessen |
| **A7 · Eine Anwendung** | Launcher startet `welt.exe` nicht mehr; Schließen des Spielfensters speichert und beendet den Kern; Release ohne Godot-Welt (ZIP ≈ 100 MB kleiner); Godot-Projekt bleibt als Entwicklungsreferenz im Repository, wird aber nicht ausgeliefert | EXE starten → nur ein Spielfenster; Release-Test grün |

---

## 5. Was sich nicht ändert

- Büro, First-Person-Steuerung, alle Mechaniken, Menüs, NexOS, Werkzeuge, Speicherstände.
- Spielkern, Spielstand-Datei und Update-System der EXE.
- Die reine Browser-Version (`npm run dev`) – sie bekommt die Außenwelt ebenfalls.
- Die Godot-Dateien werden nicht gelöscht.

---

## 6. Fortschritt

| Schritt | Status |
|---|---|
| A1 · Stadt begehbar | ✅ abgeschlossen (20.11.2026) |
| A2 · Fahren mit Third Person | ✅ abgeschlossen (20.11.2026) |
| A3 · Navigation und Aufträge | ✅ abgeschlossen (20.11.2026) |
| A4 · Kundenbesuch | ✅ abgeschlossen (20.11.2026) |
| A5 · KI-Verkehr | ✅ abgeschlossen (20.11.2026) |
| A6 · Atmosphäre | ✅ abgeschlossen (20.11.2026) |
| A7 · Eine Anwendung | ✅ abgeschlossen (20.11.2026) |
| A8 · Grafik-Update (Gebäude, Umwelt, NPCs) | ✅ abgeschlossen (20.11.2026) |

**Integration abgeschlossen:** Die EXE startet nur noch Launcher → Spielkern (unsichtbar) → **ein** Spielfenster mit Büro,
Stadt, Fahrzeugen und allen Menüs. Godot wird nicht mehr ausgeliefert.

### A1 – Stadt begehbar

**Erledigt**
- **Stadt im Hauptspiel** (`src/world/rooms/city.ts`): aus den gemeinsamen Weltdaten (`src/data/city.ts`,
  `building.ts`) – dieselbe Stadt wie in Godot, dieselben Koordinaten. Straßen mit gestrichelter Mittellinie und
  Zebrastreifen an allen Kreuzungsarmen, erhöhte Gehwege (Ring um jeden Block), Firmeneinfahrt mit abgesenktem
  Bordstein, 116 Stadtgebäude nach Typ (Wohnhaus mit Satteldach, Mehrfamilienhaus, Geschäftshaus, Bürohaus, Halle;
  Fassaden mit Fensterraster, Attika), 8 Kundengrundstücke (Gebäude nach Standorttyp, Hof mit Stellplätzen, Glastür mit
  Vordach, Firmenschild mit Name und Adresse), 138 Bäume, 152 Laternen (leuchten nachts), 24 Straßenschilder, Parkwege.
  Firmengebäude außen mit Flachdach und Attika; über dem Keller ein Nebengebäude (von innen unsichtbar).
- **Leistung:** Flächen je Material und 100-m-Kachel zusammengefasst, Gebäudefarben als Vertexfarben (ein Material je
  Fassadentyp), Bäume/Laternen instanziert, Schilder über zwei Textur-Atlanten. Die Inneneinrichtung des Firmengebäudes
  liegt auf eigenem Render-Layer und wird ab 30 m Abstand nicht gezeichnet (Kreuzung: 874 → 334 Draw Calls);
  Raycasts für Interaktion/Ablegen prüfen weiterhin alle Layer, der Keller merkt sich die Layer beim Ausblenden.
- **Kollision:** `CollisionWorld.addStatic` – Raster (16-m-Zellen) für 462 feste Kollider der Stadt (Gebäude, Bäume,
  Laternen, Schilder, Nebengebäude, Stadtrand); bewegliche Kollider (Türen, Fahrzeuge, Figuren) wie bisher.
  Die Liste ist reine Daten (`cityColliders()` in `src/world/outdoor.ts`) und wird auch im Test genutzt.
- **Sperren geöffnet:** Hecke des Firmenparkplatzes mit 8 m breiter Einfahrt (wie in Godot), Skyline-Kulisse am
  Parkplatz entfernt, gemalte Fensterausblicke entfernt – durch die Fenster sieht man die echte Stadt.
- **Innen/Außen:** Sichtweite, Nebel, Sonnenstand und Himmelslicht gleiten an der Tür in ≈ 0,8 s zwischen Innen- und
  Außenwerten. Neue Außen-Sichtweiten je Stufe (140 / 220 / 320 / 480 m, Menü zeigt beide Werte). Himmels- und
  Nebelfarbe folgen der Tageszeit.
- **Raumanzeige draußen:** Firmengelände, Straßenname (mit Hysterese an Kreuzungen), Kundengrundstück mit Adresse oder
  Viertel (`outdoorPlace`). Orte draußen zählen nicht als „besuchte Räume“.
- **Kunden-Innenräume verlegt** (`SITE_ORIGIN`, z = −900): Sie lagen mitten im heutigen Stadtgebiet (x 120–300, z 0) und
  hätten Straßen mit unsichtbaren Wänden blockiert. Alte Spielstände (Spieler oder Fahrzeug am früheren Standort)
  werden beim Laden bzw. Platzieren automatisch verschoben (`relocateLegacySitePos`). Die bisherige Fahrt mit
  Zeitsprung funktioniert unverändert.
- **Behoben (beim Test gefunden):** Das Serverbrummen galt für alles mit x > 17 und z < 7 – draußen in der Stadt wäre
  es in voller Lautstärke zu hören gewesen; jetzt nur im Serverraum.

**Getestet**
- `npm test`: **106/106** – neu `tests/outdoor.test.ts` (7): Raster-Kollision über Zellgrenzen; Innen/Außen-Erkennung;
  Ortsnamen inkl. Hysterese; Verlegung alter Positionen; keine Stadt-Kollider auf der Fahrbahn, am Firmengebäude oder
  im Keller; **Begehbarkeit per Flutfüllung (0,5-m-Raster)** vom Vorplatz durch Heckenlücke und Einfahrt zu allen 24
  Kreuzungen, vor jede Kunden-Tür und auf jeden Kundenstellplatz; Nebengebäude von außen nicht betretbar.
  `world.json` unverändert (Export-Test grün). Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180, eigener Spielstand): mit echter Steuerung und Kollision vom Empfang durch die Schiebetür,
  über Vorplatz, Parkplatz und Einfahrt auf die Gewerbestraße bis zur Hafenstraße und zurück in den Empfang;
  Stadtgebäude blockieren; Raumanzeige „Hafenstraße“ → „Empfang“; Laden über „Fortsetzen“; keine Konsolenfehler.
- Leistung (AMD Radeon integriert, Browser-Ansicht, Median aus 25 Bildern mit `gl.finish`): Empfang 2,3 ms,
  Flur 2,3 ms, Vorplatz 0,9 ms, Straße 0,7 ms, Kreuzung 1,3 ms, Stadtmitte 0,6 ms. Draw Calls draußen 122–157,
  an der Kreuzung mit Blick aufs Firmengebäude 334; im Gebäude kostet die Stadt durch die Fenster ≈ 40 Draw Calls
  (die entfallenen gemalten Ausblicke kosteten ähnlich viel).

**Bekannte Punkte / Grenzen**
- ~~Fahren aus dem Fahrersitz~~ → in A2 ersetzt.
- Kundengebäude sind von außen fertig, aber noch nicht betretbar (A4); Aufträge vor Ort laufen weiter über die
  bisherige Fahrt mit Zeitsprung.
- Kein KI-Verkehr und keine Passanten auf den Stadtgehwegen (A5); Passanten gibt es wie bisher vor der Firma.
- ~~Sonne ohne Tagesbogen, keine Fenster nachts~~ → in A6 ergänzt.

### A2 – Fahren mit Third Person

**Erledigt**
- **Fahrmodell** (`src/world/vehicleDrive.ts`, rein und in Node getestet) mit den Werten des Godot-Fahrzeugs
  (`vehicle.gd`): bis ≈ 60 km/h, zügiges Anfahren (≈ 30 m in 3 s), Bremse 60 → 0 km/h in ≈ 1,9 s, Rückwärtsgang erst
  nach dem Halt (bis 14 km/h), Ausrollen, Handbremse (Leertaste), Lenkeinschlag 0,55 rad im Stand → 0,18 rad bei
  Höchstgeschwindigkeit, Lenkrad wird nachgeführt; Einspurmodell (kinematisch, wie Godots KI-Verkehr). Vorderräder
  schlagen sichtbar ein.
- **Kollision beim Fahren:** Karosserie als Kreisreihe gegen alle Boxen der Welt (Gebäude, Hecken, Laternen, Bäume,
  geparkte Fahrzeuge, Passanten). Frontal bleibt das Fahrzeug stehen, streifend gleitet es an der Wand entlang;
  Aufprallgeräusch nach Stärke.
- **Third-Person-Kamera nur beim Fahren:** eigene Verfolgerkamera (`field.camera`), die `Game` ausschließlich rendert,
  solange gefahren wird – zu Fuß bleibt es immer die Ich-Perspektive. Hinter und über dem Fahrzeug, folgt weich;
  **Maus dreht die Kamera um das Fahrzeug** (auch von oben), Mausrad ändert den Abstand (3,5–14 m); ohne Mausbewegung
  schwenkt sie in Fahrt hinter das Fahrzeug zurück (rückwärts nach vorn). Vor Gebäuden und Wänden rückt sie heran
  (niedrige Hindernisse wie Hecken nicht). Sichtfeld wie die Spielereinstellung, Maus-Empfindlichkeit/Umkehr ebenso.
  Die Nachbearbeitung (Bloom/AO) wechselt die Kamera mit.
- **Aussteigen:** nur im Stand (sonst Hinweis „Erst anhalten …“), an einer freien Stelle wie in Godot (Fahrerseite,
  sonst Beifahrerseite, hinten, vorn) → **automatisch Ich-Perspektive** mit der Blickrichtung der Kamera. Das Fahrzeug
  bleibt stehen; die Position wird mit `parkVehicle` gespeichert (dieselbe Kernfunktion wie die Godot-Welt, im
  Hybridbetrieb also auch im Spielkern).
- **Anzeige:** Fahrzeugname mit Geschwindigkeit (km/h) und Tasten (W/S, A/D, Leertaste, M, E).
- Neu: `Input.consumeWheel()` (Mausrad bei Pointer-Lock), `CollisionWorld.overlaps(p, r, filter)`.

**Getestet**
- `npm test`: **113/113** – neu `tests/vehicle-drive.test.ts` (7): Anfahren und Höchstgeschwindigkeit, Bremszeit,
  Rückwärtsgang erst nach dem Halt, Handbremse/Ausrollen, Lenkung (Richtung, Einschlag nach Tempo, im Stand keine
  Drehung), Kollision frontal und streifend, Ausstiegsstellen inkl. „zugestellt“, Kamera (hinten oben, Maus-Orbit,
  Zurückschwenken nur in Fahrt, Zoom, Heranrücken an Gebäuden, nicht an Hecken). Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180, eigener Spielstand, Tasten über die Debug-Schnittstelle): Transporter auf dem
  Firmenparkplatz → einsteigen (E) → Kamera hinter dem Fahrzeug → durch die Einfahrt auf die Gewerbestraße →
  60 km/h → Aussteigen bei Tempo abgelehnt → Handbremse (2,4 s) → aussteigen: Figur 2,1 m neben dem Fahrzeug,
  Ich-Perspektive, Fahrzeug steht, Parkposition gespeichert, geparktes Fahrzeug blockiert → wieder einsteigen,
  rückwärts 14 km/h, aussteigen. Keine Konsolenfehler. Bildzeit beim Fahren 1,4 ms (Median).

**Bekannte Punkte / Grenzen**
- ~~Fahrten zum Kunden mit Zeitsprung~~ → in A3 ersetzt.
- Keine Scheinwerfer/Bremslichter und kein Motorgeräusch (A6); Rammen hat keine Schadensfolgen.
- Mit echter Maus und Pointer-Lock noch nicht von dir gespielt – Kamera-Empfindlichkeit und Zurückschwenken lassen sich
  bei Bedarf leicht nachjustieren (`updateChase`).

### A3 – Navigation und Aufträge

**Erledigt**
- **Navigation** (`src/world/navigation.ts`, rein und in Node getestet) – Übertragung von `gps.gd`/`navigation.gd`:
  Projektion auf die Straße, Route im Straßennetz (Dijkstra aus `src/data/city.ts`, gleiche Längen wie Godot),
  Ausfahrt über die Firmeneinfahrt bzw. den Kundenhof, Restlänge und Abweichung, Versatz auf die rechte Fahrspur,
  Zonen (Firmengelände, Kundengrundstück), Ziele (Kunden mit angenommenem Außendienstauftrag, danach die Firma) und
  automatische Zielwahl wie in Godot.
- **GPS in der Welt** (`src/world/rooms/gps.ts`): Routenband auf der rechten Spur, Neuberechnung ab 20 m Abweichung,
  nach der Ankunft automatisch das nächste Ziel (sonst die Firma); **N** wechselt das Ziel. In den Kunden-Innenräumen
  ruht das GPS.
- **Anzeige** (`src/ui/NavHud.ts`): Minikarte rechts (in Blickrichtung gedreht, Nordmarke, Route, Ziel; Richtungspunkt
  am Rand, wenn das Ziel weiter weg ist), Zielzeile „Ziel · Adresse · Entfernung“, **M** öffnet den Stadtplan
  (Norden oben, Straßennamen, alle Kunden beschriftet, Route, eigene Position). Sichtbar im Freien und beim Fahren.
- **Abfahrt/Ankunft statt Zeitsprung:** Verlässt das gefahrene Fahrzeug Firmengelände bzw. Kundengrundstück, meldet
  das Spiel `departVehicle` (Standort „unterwegs“). Hält es ≥ 0,8 s mit ≤ 2 km/h auf dem Grundstück eines Ziels,
  folgt `arriveVehicle` mit der gefahrenen Strecke (Kilometerzähler, 40 m ≙ 1 km): Fahrtkosten nach Strecke, Fahrzeug
  und Spieler beim Kunden, **Arbeitszeit vor Ort beginnt**. Dieselben Kernfunktionen wie die Godot-Welt – im
  Hybridbetrieb also auch im Spielkern. Die Spielzeit läuft während der Fahrt normal. Die alte Zielwahl mit Zeitsprung
  ist aus der Welt entfernt (die Funktion `travel` bleibt im Code für Tests/alte Abläufe).
- **Kundengrundstück ↔ Innenraum** (`src/world/rooms/plots.ts`): Nach der Ankunft führt die Eingangstür des
  Kundengebäudes („E – Eintreten“) in den bestehenden Innenraum des Standorts (alle Stationen, Diagnose, Bericht wie
  bisher). Durch die Eingangstür hinaus steht man wieder vor dem Kundengebäude in der Stadt neben dem Fahrzeug. Ohne
  Ankunft bzw. ohne Auftrag ist die Tür geschlossen (mit Hinweis). Klingeln, Kundendialog und Geräteübergabe → A4.
- **Alte Spielstände:** Fahrzeuge, die nach einer früheren Fahrt mit Zeitsprung noch am Parkplatz eines
  Kunden-Innenraums stehen, erscheinen auf dem Stellplatz des Kundengrundstücks in der Stadt.
- **Fahrmodell verbessert (beim Test gefunden):** Drehpunkt ist jetzt die Hinterachse statt der Fahrzeugmitte. Vorher
  schwenkte das Heck beim Einlenken seitlich aus und stieß auf dem engen Firmenparkplatz an die Gebäudewand – der
  Transporter kam nicht in die Einfahrt.

**Getestet**
- `npm test`: **119/119** – neu `tests/navigation.test.ts` (5): Projektion, Routenlängen gleich dem Straßennetz für alle
  Kunden, Routen entlang der Straßen, Navigationsroute mit Ausfahrt/Hofausfahrt, Restlänge/Abweichung, Spurversatz,
  Zonen, Ziele, automatische Zielwahl, Entfernungsformat, **Abfahrt und Ankunft** entlang einer echten Route
  (Strecke ≈ 4 km wie bisher bei der Bäckerei), keine Ankunft auf fremden Grundstücken, Sprünge zählen nicht. In
  `tests/vehicle-drive.test.ts` zusätzlich: Transporter biegt vom Firmenparkplatz in die Einfahrt (Regression).
  Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180, eigener Spielstand, Auftrag „Netzstörung“ bei Bäckerei Schmitz): Ziel und Route automatisch
  (170 m), Routenband und Minikarte sichtbar → Fahrt dem Routenband entlang → Abfahrt an der Einfahrt gemeldet →
  Ankunft auf dem Hof: Fahrzeug/Spieler bei der Bäckerei, **4 km, 1,36 € gebucht, Arbeitszeit gestartet**, nächstes
  Ziel „Firma“ → aussteigen, zur Tür, „Eintreten“ → Laden-Innenraum (Raumanzeige, GPS ruht) → durch die Schiebetür
  hinaus vor die Bäckerei → einsteigen → Rückfahrt → Ankunft „Firma“. Stadtplan (M) geprüft. Keine Konsolenfehler.

**Bekannte Punkte / Grenzen**
- Der Kilometerzähler einer laufenden Fahrt wird nicht gespeichert (Laden mitten in der Fahrt → Strecke ab dort).
- Fahrten zu Fuß zählen nicht als Ankunft (nur mit Fahrzeug, wie in Godot).
- Das Routenband zeigt die ganze Route inklusive des schon gefahrenen Teils (wie in Godot).
- Kunden-Innenräume sind weiterhin die vier Vorlagen der Web-Version (eine je Standorttyp), nicht 1:1 das Gebäude
  in der Stadt.

### A4 – Kundenbesuch und mobile Werkstatt

**Erledigt**
- **Haustür mit Klingel** (`src/world/rooms/plots.ts`, nach `customer_site.gd`): Glastür mit Rahmen und Griff, Klingel mit
  Schild. „E – Klingeln“ (auch mit einem Gerät in der Hand) → Klingelton → nach 1,5–3 s (je Kunde verschieden) gleitet
  die Tür auf, der **Ansprechpartner tritt heraus und winkt** (Figur aus dem Namen und der Kunden-ID, schaut zum
  Spieler) → **Kundendialog**. Entfernt man sich mehr als 9 m, geht der Kunde hinein und die Tür schließt; erneutes
  Klingeln jederzeit.
- **Kundendialog** (`src/world/visitPanel.ts`, rein und getestet; Daten aus der Kernfunktion `doorbell`): Ansprechpartner
  mit Funktion, Begrüßung je Kundenzufriedenheit, je Auftrag Anliegen in Kundenworten, Station, Zeit vor Ort, Status,
  Gerät und wo es gerade ist, **fehlendes Werkzeug/Material im Fahrzeug (rot)**. Knöpfe je nach Stand:
  „Auftrag … besprechen und starten“ (`beginVisit`), „Gerät entgegennehmen“, „Repariertes Gerät zurückgeben“, Ursache
  wählen + „Bericht bestätigen lassen und abrechnen“ (`submitReport`), „Hereinkommen“ (Netzwerk-/Serverarbeiten und
  Geräte ohne Werkstattfahrzeug im bestehenden Innenraum), „Verabschieden“. Ohne Firmenwagen fragt der Kunde nach dem
  Werkzeug; ohne Auftrag „kein Termin“.
- **Kundengerät zum Tragen:** Solange der Spielstand „Gerät beim Spieler“ sagt, ist es ein tragbarer Gegenstand
  (Desktop-PC, Notebook, Drucker – Modelle der Web-Version) in der Hand; ablegen/aufheben wie andere Gegenstände.
- **Mobile Werkstatt im Transporter** (`src/world/rooms/vanWorkshop.ts`, nach `van_workshop.gd`): Hecktür an
  Transporter und IT-Service-Transporter („Laderaum betreten“, auch mit Gerät in der Hand; nicht während der Fahrt) →
  begehbarer Laderaum: Riffelblechboden, Verkleidung mit Zurrschienen, LED-Leisten mit Licht, geöffnete Hecktüren mit
  Blick nach draußen, **Arbeitsbank** (ESD-Matte, Schraubstock, Lötstation, Lupenleuchte), **3 Schubladen** (öffnen,
  Inhalt), **Werkzeugwand** mit dem geladenen Werkzeug und **Regal** mit den Ersatzteilen im Fahrzeug (Name und Anzahl
  aus dem Spielstand), Kabeltrommeln. Gerät auf die Bank legen → **Reparaturfenster**: Fehlerbild, Prüfschritte mit
  Dauer und Ergebnis, Ursachen mit Ersatzteil und Bestand im Fahrzeug, Diagnose, Reparatur (Teil aus dem Fahrzeug),
  Fehlversuche, Arbeitsprotokoll, Gerät von der Bank nehmen. Hinaus durch die Hecktür (E oder einfach hinausgehen)
  → hinter dem Fahrzeug. Der Servicewagen hat keinen Laderaum (Gerät wird wie bisher drinnen geprüft).
- Raumanzeige „Laderaum · mobile Werkstatt“; GPS und Minikarte ruhen dort.
- Alle Spielregeln sind die bestehenden Kernfunktionen aus Godot-Phase 8/9 (`doorbell`, `beginVisit`,
  `takeOnsiteDevice`, `storeDeviceInVehicle`, `benchInfo`, `takeDeviceFromVehicle`, `returnOnsiteDevice`,
  `submitReport`) – im Hybridbetrieb also auch im Spielkern. Keine neuen Regeln, nur Welt und Oberfläche.

**Getestet**
- `npm test`: **122/122** – neu `tests/visit-panel.test.ts` (3): Dialog ohne Ankunft (Kunde vermisst den Firmenwagen,
  Start abgelehnt); **kompletter Werkstattablauf über die Knöpfe** von Dialog und Arbeitsbank gegen den Kern (starten,
  Hinweis „Hände frei“, Gerät nehmen, auf die Bank, Prüfschritte, Diagnose, Reparatur mit Teil aus dem Fahrzeug,
  von der Bank, Bericht erst nach Rückgabe, abrechnen); Servicewagen ohne Arbeitsbank → „Hereinkommen“ statt Übergabe.
  Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180, Transporter mit Werkzeug und 2 × RAM, Auftrag „Hardwareaustausch“ bei Bäckerei Schmitz):
  vor der Tür „Klingeln“ → „Es klingelt …“ → Kundin (Maria Schmitz, Inhaberin) tritt heraus und winkt, Dialog mit beiden
  offenen Aufträgen (beim Netzwerkauftrag fehlendes Werkzeug/Material rot) → T-1004 starten (Protokoll „Geklingelt, von
  Maria Schmitz empfangen“) → Desktop-PC entgegennehmen (in der Hand) → Hecktür → Laderaum → auf die Arbeitsbank →
  5 Prüfschritte, Diagnose RAM, Reparatur (RAM im Fahrzeug 2 → 1) → von der Bank → durch die Hecktür hinaus → klingeln →
  zurückgeben → Ursache RAM, abrechnen: **Auftrag gelöst, 235 € gebucht** (wie im Godot-Werkstatttest). Keine
  Konsolenfehler.

**Bekannte Punkte / Grenzen**
- Der Laderaum ist – wie in Godot und wie der Keller – ein eigener Raum (man „steigt um“); er fährt nicht mit.
- Ein abgelegtes Kundengerät bleibt liegen; laut Spielstand trägt man es weiter und hat es nach dem Laden wieder in der
  Hand (wie in Godot).
- Kein Ton für das Öffnen der Kundentür außer dem Türgeräusch; Kunden sprechen nicht hörbar.

### A5 – KI-Verkehr und Passanten

**Erledigt**
- **Verkehrssimulation** (`src/world/trafficSim.ts`) – 1:1-Übertragung von `godot/scripts/world/traffic.gd`, rein und in
  Node getestet: Fahrzeuge kinematisch auf den Spuren und Abbiegewegen des Verkehrsnetzes (`src/data/traffic.ts`, schon
  aus Godot-Phase 6), Abstand nach dem Intelligent Driver Model, Ampeln (zwei Phasen, Gelb: halten wenn möglich),
  Vorrang geradeaus/rechts vor links, Einfahrt nur bei freien Konfliktwegen und Platz hinter der Kreuzung,
  **Reservierung der Kreuzung im Moment der Entscheidung**, räumende Linksabbieger bei Gelb, kein Aushungern;
  Hindernisse (Spielfigur, Firmenfahrzeuge geparkt und gefahren): bremsen oder nach links ausweichen, wenn der
  Gegenverkehr frei ist.
- **Darstellung** (`src/world/rooms/traffic.ts`): wie in Godot instanziert – Karosserie in 8 Farben, Glas, Räder,
  Scheinwerfer und Rückleuchten (leuchten nachts), Ampelmasten mit Gehäuse und Lichtern je Phase (rot/gelb/grün). Feste
  Schrittweite 1/30 s. Anzahl nach Sichtweite: 25 / 40 / 55 / 70.
- **Kollision:** Jedes KI-Fahrzeug hat einen Kollider (nur in Spielernähe aktiv) – Spielfigur und Firmenwagen fahren
  nicht hindurch; Ampelmasten blockieren.
- **Passanten auf den Stadtgehwegen** (`src/world/rooms/pedestrians.ts`): Figuren der Web-Version (verschiedene Rollen,
  Jogger rennt) gehen auf der Gehwegmitte um die Blöcke, bleiben stehen, wenn die Spielfigur im Weg steht, haben
  Kollider. Gezeichnet nur in der Nähe; wer zu weit weg ist, taucht in 30–60 m Entfernung auf einem nahen Block wieder
  auf. Anzahl = doppelte Passantenzahl vor der Firma (6–18). Die Passanten vor der Firma bleiben unverändert.

**Getestet**
- `npm test`: **126/126** – neu `tests/traffic-sim.test.ts` (4), **Godots Verkehrstest übertragen**: 50 Fahrzeuge,
  10 Minuten synchron gerechnet mit Überschneidungsprüfung (orientierte Rechtecke): keine Überschneidung, kein
  Rotlichtverstoß, jedes Fahrzeug ≥ 500 m, Durchschnitt 15–50 km/h, kein Stillstand über 90 s; robust mit 36 und
  80 Fahrzeugen anderer Startbelegung; nie zwei Ampelachsen grün; Fußgänger auf der Spur nie berührt (bremst/weicht aus
  und fährt weiter), am abgestellten Firmenwagen vorbei. Rechenzeit ≈ 0,02 ms je Schritt (50 Fahrzeuge).
  Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180): 40 Fahrzeuge, nach 26 s kein Rotlichtverstoß; Schlange an einer roten Ampel sichtbar;
  Spielfigur als Fußgänger auf der Fahrbahn: das Auto bremst 39 → 15 km/h, weicht 1,75 m aus, fährt vorbei und
  kehrt auf die Spur zurück; Passanten im Park und auf Gehwegen. Welt-Aktualisierung 0,1 ms, Bild 1,2 ms (Median).
  Keine Konsolenfehler.

**Bekannte Punkte / Grenzen**
- Wie in Godot: ein Fahrstreifen je Richtung, kein Überholen zwischen KI-Fahrzeugen, kein Schaden/Unfallsystem; KI-Autos
  bleiben beim Rammen unbeeindruckt stehen.
- Passanten überqueren keine Straßen (sie umrunden ihren Block).
- Zusammenstoß des selbst gefahrenen Firmenwagens mit KI-Fahrzeugen nur über die Logik (Tests) geprüft, nicht im
  Browser gefahren.

### A6 – Atmosphäre und Tageszeit

**Erledigt**
- **Tageszeit wie in Godot** (`src/world/atmosphere.ts`, rein und getestet; Übertragung von `atmosphere.gd`):
  Sonnenbogen 6:00–20:30 mit Höchststand ≈ 58° gegen 13:15 (morgens Osten, mittags Süden, abends Westen),
  Sonnenfarbe und -stärke (warm am Morgen/Abend), Mondlicht bei Nacht (schwach, bläulich), Himmelsverlauf
  Zenit/Horizont/Boden mit Abendrot, Himmelslicht und Belichtung nach Tageszeit.
- **Himmelskuppel** (`src/world/sky.ts`): Farbverlauf mit Sonnen- bzw. Mondscheibe, folgt der Kamera; Dunst und
  Hintergrund nehmen die Horizontfarbe an – Himmel und Ferne gehen ineinander über (auch durch die Bürofenster).
- **Licht im Freien:** Sonnenrichtung nach Sonnenstand (Schatten wandern über den Tag), größerer Schattenbereich
  draußen (×2,5), damit Häuser lange Schatten werfen; im Gebäude bleibt das bisherige Licht „durch die Decke“ –
  der Übergang an der Tür gleitet wie Sichtweite und Nebel.
- **Nacht:** Fenster der Stadthäuser und Kundengebäude leuchten (je Fassade 4 × 4 Felder mit zufällig erleuchteten
  Fenstern in warmen und kühlen Tönen, ≈ 45 %), Laternenköpfe leuchten, **echte Lichter an den nächsten Laternen**
  (4 bei „Standard“, 6 bei „Hoch“, keine bei „Einfach“ – feste Anzahl, keine Shader-Neukompilierung beim Tageswechsel),
  Scheinwerfer und Rückleuchten des Verkehrs (A5).
- **Grafikstufen:** Sichtweite draußen (A1), Verkehrsdichte (A5), Passanten (A5), Laternenlichter und Schatten folgen den
  bestehenden Grafikeinstellungen.

**Getestet**
- `npm test`: **128/128** – neu `tests/atmosphere.test.ts` (2): Aufgang/Untergang/Höchststand, Himmelsrichtungen,
  normierte Sonnenrichtung, Licht mittags/abends/nachts (Farbe, Stärke, Mond), Abendrot, stetiger Verlauf über 24 h.
  Typprüfung und Build fehlerfrei.
- Browser (Testserver 5180): 7:30 Morgenlicht, 20:00 warmes Abendlicht mit rötlichem Dunst und tief stehender Sonne,
  22:30 Nacht mit dunkelblauem Himmel, erleuchteten Fenstern, leuchtenden Laternen und Lichtkegeln auf Gehweg und
  Fahrbahn. Keine Konsolenfehler.
- Leistung (Median aus 31 Bildern mit `gl.finish`, Spielschleife gedrosselt): Empfang 2,1 ms, Flur 2,6 ms,
  Büro nachts 1,5 ms, Straße 1,1 ms (Tag) / 1,4 ms (Nacht), Kreuzung nachts 1,0 ms – auf dem Stand von A1; die
  Laternenlichter kosten ≈ 0,1–0,3 ms. (Messungen bei laufender Spielschleife im sichtbaren Testbereich schwanken
  stark und sind nicht aussagekräftig.)

**Bekannte Punkte / Grenzen**
- Kein Wetter (Regen, Wolken) – wie in Godot eine spätere Erweiterung.
- Die Nacht ist bewusst nicht ganz dunkel (höhere Belichtung wie in Godot), damit man sich orientieren kann.
- Firmenwagen haben noch keine eigenen Scheinwerfer.

### A7 – Eine Anwendung

**Erledigt**
- **Launcher** (`desktop/launcher/launcher.gd`): startet `welt.exe` nicht mehr. Ablauf: Updates → Spielkern (unsichtbar)
  → Spielfenster (Edge-App-Fenster, vom Kern ausgeliefert). Das Startfenster bleibt offen, bis sich das Spielfenster beim
  Kern angemeldet hat, und schließt sich dann; lässt sich das Fenster nicht öffnen, erscheint eine Fehlermeldung und der
  Kern wird sauber beendet. Danach läuft nur noch **ein** sichtbares Programm.
- **Fenster schließen = speichern und beenden** (`core/server.ts`): Mit `ITCS_EXIT_WITH_UI=1` (setzt der Launcher)
  speichert und beendet sich der Kern, sobald das letzte Spielfenster getrennt ist und sich innerhalb von 8 s
  (`ITCS_UI_GRACE_MS`, reicht für „Neu laden“) keins wieder anmeldet. Meldet sich nie ein Fenster an, endet der Kern
  nach 5 min (`ITCS_UI_WAIT_MS`) – kein unsichtbarer Restprozess. Andere Clients (Godot, Tests) halten ihn nicht am
  Leben. Ohne die Variable (`npm run core`, Entwicklung, Tests) verhält sich der Kern wie bisher. `/health` meldet
  zusätzlich `ui_clients`.
- **Spielerposition im Kern-Spielstand** (vorher: Start immer am Eingang, weil die Position zur Godot-Welt gehörte):
  Das Spielfenster meldet seine Position 2×/s und vor jedem Speichern (`pose` mit `world: 'web'` und `pitch`,
  `HybridClient.reportPose`, nur bei Änderung). „Fortsetzen“ stellt sie wieder her (`playerFromPose`), auch nach dem
  Hauptmenü und nach einem Import; Positionen der Godot-Welt werden ignoriert (Start am Eingang). Verlegte
  Kundenstandorte werden wie beim Browser-Spielstand korrigiert. Ungültige Positionen lehnt der Kern ab.
- **Bestehende Spielstände:** Kern-Spielstände (Version 2) laden unverändert. Exporte der Web-Version (Version 1)
  behalten beim Import in den Kern jetzt ihre Position (`convertSave`), ebenso Exporte aus dem Startbildschirm im
  Client-Modus. Browser-Spielstände (IndexedDB) sind unberührt.
- **Release** (`scripts/release-windows.mjs`): ohne Godot-Welt – nur Launcher, Node, Kern, Oberfläche. **ZIP 70,5 MB**
  (vorher 107 MB). `LIESMICH.txt`/`LIZENZEN.txt` angepasst. Ein Update von einer älteren Version entfernt `app\welt`
  automatisch (der ganze `app`-Ordner wird getauscht).
- **Behoben (beim Release-Test gefunden):** Beim Update blieb ein leerer Ordner `app.alt` zurück – Ordner, die aus dem
  OneDrive-Projektordner kopiert wurden, tragen das Attribut „Schreibgeschützt“, Windows verweigert dann das Löschen.
  `rm_rf` im Launcher entfernt das Attribut und wiederholt kurz (verzögertes Löschen großer Dateien).
- Das Godot-Projekt (`godot/`) bleibt unverändert als Entwicklungsreferenz im Repository (`npm run godot` usw.
  funktionieren weiter), wird aber nicht ausgeliefert.

**Getestet**
- `npm test`: **130/130** – neu in `tests/core.test.ts`: Fenster schließen → Kern speichert (mit Position) und beendet
  sich mit Code 0; „Neu laden“ innerhalb der Wartezeit hält ihn am Leben; ein Godot-Client hält ihn nicht am Leben;
  ungültige Position ignoriert; ohne `ITCS_EXIT_WITH_UI` läuft der Kern weiter; `HybridClient.reportPose` (Schwelle,
  Speichern, Position für „Fortsetzen“). `tests/core-api.test.ts`: Übernahme Version 1 mit Position, Godot-Pose → Eingang.
  Typprüfung (beide Konfigurationen) fehlerfrei.
- `npm run release:win` + `npm run release:test`: **RELEASETEST OK** – Launcher-Selbsttest 15/15 (u. a. keine
  `app\welt`, simuliertes Spielfenster an-/abgemeldet, Kern beendet sich selbst, Spielstand mit Stadtposition, Position
  nach Neustart wieder da); im Release nur `IT-Company-Simulator(.exe/_console.exe)` und `app\node\node.exe`; Update,
  Installation, Signaturen.
- **Von Hand mit echtem Fenster** (eigener Datenordner): EXE gestartet → Launcher beendet sich, es laufen nur der Kern
  (unsichtbar) und das Fenster „IT Company Simulator“ – kein `welt.exe`; Fenster regulär geschlossen → nach 8 s
  „Spielfenster geschlossen – Spiel wird beendet“, gespeichert, Kern beendet.

**Bekannte Punkte / Grenzen**
- Das Spielfenster ist weiterhin ein Edge-App-Fenster (ohne Adressleiste). Eine eigene Fensterhülle wäre ohne
  Code-Signing-Zertifikat unsigniert und würde von Smart App Control blockiert.
- Ohne Edge öffnet sich das Spiel im Standardbrowser; Schließen des Tabs beendet den Kern ebenfalls.
- Das Zurückholen der Position im Client-Modus ist über Tests und die Kernseite geprüft; im eingebauten Browser-Bereich
  ließ sich der Client-Modus nicht öffnen (Verbindungen zu 127.0.0.1 dort gesperrt).
- Steht man beim Speichern im Fahrzeug, startet man nach dem Laden zu Fuß an der gespeicherten Stelle (wie in der
  Browser-Version); das Fahrzeug steht an seiner Parkposition.
### A8 – Grafik-Update: Gebäude, Umwelt, NPCs (20.11.2026)

**Analyse (vorher)**
- **Fehlende Wände am Anbau:** `rooms/annex.ts` blendete die komplette Hülle des Anbaus Ost (Außen-/Innenwände, Böden,
  Decke) aus, solange er nicht angemietet war oder man nicht direkt daneben stand. Dach und Türen blieben sichtbar –
  von außen sah man Türen und ein Dach über einer leeren Fläche; die Wand-Kollider waren trotzdem aktiv (unsichtbare
  Wände). Zusätzlich fehlte an den vier Außenecken ein 10 × 10 cm Wandstück (stumpf gestoßene Wände).
- **Gedränge vor dem Geschäft:** `rooms/street.ts` ließ bis zu 9 Figuren auf **einer** Spur (z ≈ −3,15) quer über den
  Firmenparkplatz direkt vor dem Eingang laufen (dicht an den Hecken), zusätzlich bis zu 18 Stadt-Passanten, die
  rund um die nahen Blöcke ohne jede Kollisionsprüfung auf festen Linien liefen (u. a. durch Straßenschilder).
- **Rutschende Füße:** Schrittfrequenz (fest 5,4 rad/m) passte nicht zur Schrittlänge; Becken schwebte/sank sinusförmig.
- **Leistung:** jede Figur 12 Meshes (+ 12 Schatten-Draw-Calls).

**Umgesetzt**
- **Gebäude:** Anbau-Hülle immer sichtbar (nur Licht und Einrichtung hängen an der Anmietung); neue Außenhülle
  `rooms/facade.ts` direkt aus den Wanddaten: Faserzement-Fassadenplatten (Ecken geschlossen), Natursteinsockel,
  Fensterrahmen und Aluminium-Fensterbänke außen, Attika-Abdeckung, Regenrinnen mit Fallrohren, Dachaufbauten,
  Wandleuchten, Glasvordach mit Downlights, beleuchtetes Firmenschild, Hausnummer, Pflanzkübel, Pollerleuchten,
  Fahrradständer mit Rädern. Vor der außen laufenden Schiebetür nur flache Teile (unterhalb der Türhöhe).
- **Umwelt:** `streetFurniture.ts` (rein, testbar) + `rooms/streetscape.ts`: ≈ 500 Möbel/Schilder im
  Möblierungsstreifen (Bänke, Mülleimer, Fahrradständer, Briefkästen, Litfaßsäulen, Bushaltestellen, Pflanzkübel,
  Hydranten, Verkehrszeichen 30/50/Zebrastreifen/Vorfahrt/Halteverbot/Bus), Granit-Bordsteine, Rinnsteine,
  Schachtdeckel und Abläufe, Parkplätze mit 110 geparkten Autos, Hauszufahrten, Vorgartenhecken, Straßenbäume, vier
  Baumarten (`vegetation.ts`), Büsche, Blumenbeete, Parkbänke, Schaufenster mit Ladeninnerem, Markisen und
  Ladenschildern (nachts beleuchtet), Hauseingänge, Balkone, Rolltore, Hintergrundbebauung außerhalb der Stadtgrenze,
  bessere Rasen-/Asphalttexturen, buschige Hecken am Firmengelände. Pkw-Modell mit Profil (`carModel.ts`) für Verkehr
  und geparkte Autos.
- **NPCs:** Figur = **ein** gehäutetes Mesh (Knochen statt Gruppen) + Gesicht → 2 Draw Calls; Kopf kleiner
  (≈ 6,7 Kopflängen), Hals, flachere Schultern; Materialklassen über die Vertexfarbe (Haut leicht glänzend, Stoff matt
  mit feiner Struktur, Haar); neue Rollen (Studierende, Touristen, Handwerker, Kuriere, Einkaufende), Einkaufstasche,
  farbige Rucksäcke, abwechslungsreichere Passanten; keine doppelten Looks in der Bevölkerung.
- **Navigation** (`crowd.ts`, rein, testbar): Gehweg-Graph mit Zebrastreifen, Dijkstra-Wege zu unterschiedlichen
  Zielen, eigene Spur je Passant im freien Gehbereich, Ausweichen (Passanten, Spielfigur, Hindernisse mit Gleiten),
  Warten am Zebrastreifen (Passanten auf der Fahrbahn sind Hindernisse für den Verkehr), Festsitz-Erkennung
  (Ausweichschritt → neuer Weg → Umsetzen), höchstens zwei Passanten gleichzeitig vor dem Firmengelände, niemand bleibt
  dort stehen, Pausen nur an ruhigen Stellen. `rooms/pedestrians.ts` ist jetzt die einzige Bevölkerung (8/12/16/22 je
  Sichtweite); Telefonieren, Handy, Uhr, Umschauen, Schaufenster, Gespräche, Polizeistreife, Joggende, Lieferanten,
  Sitzende auf Bänken (Obdachloser jetzt an der Gewerbestraße, nicht vor der Firma).
- **Animation:** Gang mit dreieckiger Hüftkurve, Standbein exakt am Boden, Schrittphase aus der **gemessenen**
  Strecke und Schrittweite je Tempo (kein Gleiten), Tippelschritte beim Drehen im Stand, Gewichtsverlagerung im
  Stehen, neue Gesten (Umschauen, Uhr, Hände in den Taschen, Arme verschränkt).
- **Grafik:** Im Freien spiegelt sich der Himmel der Tageszeit (eigene Umgebungs-Map inkl. Sonne, nur bei Änderung
  neu berechnet); Draw Calls gesenkt (Stadt-Kacheln 200 m, Straßenraum 400 m mit zusammengefassten Materialien,
  Hintergrund ohne Schatten, Figuren 2 statt 12 Meshes).

**Getestet**
- `npm test` **136/136** – neu `tests/crowd.test.ts`: Außenwände umschließen den Grundriss lückenlos, Ausstattung nur im
  Möblierungsstreifen (Gehbereich frei, nichts in Gebäuden, Autos auf Grundstücken), Gehweg-Graph zusammenhängend und
  hindernisfrei, **4 Minuten Simulation mit 24 Passanten**: kein Eindringen in Hindernisse, kein Feststecken > 10 s,
  höchstens drei vor dem Firmengelände, verschiedene Ziele; Spielfigur im Weg → Abstand > 0,45 m und vorbei; Standfuß
  bleibt am Boden und gleitet kaum. Typprüfung und Build fehlerfrei.
- Im Spiel (eingebauter Browser): Gebäude von allen Seiten geschlossen, Nachtbeleuchtung, 60 s Live-Lauf mit 16
  Passanten: längster Stillstand 5,8 s, nie mehr als 1 vor der Firma, Mindestabstand 0,86 m, kein Eindringen in
  Hindernisse, Zebrastreifen genutzt. Draw Calls (inkl. Schatten/AO): Straße 2 079 → 1 069, Ladenstraße 1 764 → ≈ 400,
  Park 1 776 → ≈ 430. Aufbau des Straßenraums ≈ 1 s.

**Bekannte Punkte / Grenzen**
- Die Figuren bleiben aus Grundkörpern gebaut (keine externen Modelle/Texturen – keine Lizenzfragen); ohne Sprunggelenk
  taucht die Fußspitze kurz vor dem Aufsetzen bis 2,5 cm in den Boden.
- Die Godot-Welt (`godot/`, nicht mehr ausgeliefert) ist unverändert; sie baut den Anbau ohnehin immer vollständig.
- Draw Calls im Firmengebäude unverändert hoch (Inneneinrichtung, vorhandener Stand).

### A9 – Mega-Update: Menschen, Autos, Straßenleben (20.11.2026)

**Analyse (vorher)**
- Menschen aus Grundkörpern (Kapseln/Kugeln), Autos aus wenigen Quadern pro Fahrzeug (`carModel.ts`), alle Pkw
  gleich proportioniert; Straßenbelag und Pflaster als gezeichnete Canvas-Texturen.
- Gehwege liegen optisch 10 cm über der Fahrbahn, Figuren liefen aber auf Höhe 0 – Füße steckten im Pflaster.
- Verkehr: jede Fahrzeug-Instanz wurde in beiden Detailstufen gezeichnet (ausgeblendete nur auf Größe 0 skaliert).

**Assets (nur gemeinfrei, CC0 – Quelle und Lizenz je Datei in `LIZENZEN.txt` der Auslieferung)**
- `public/assets/characters/mannequin.glb` (6,7 MB): Quaternius „Universal Animation Library“, Mannequin mit
  53 Knochen und 46 Animationen (Gehen, Joggen, Sprinten, Sitzen, Sprechen, Fahren, Interagieren …).
- `public/assets/textures/` (≈ 5 MB): Poly Haven „Asphalt 02“ und „Concrete Pavers“ (Verbundpflaster), je Farbe,
  Normal- und Rauheitskarte als 1k-JPG. Gesamtgröße aller neuen Assets ≈ 12 MB (Grenze 300 MB).

**Umgesetzt**
- **Autos** (`cars/carSpecs.ts` rein, `cars/carShape.ts`, `cars/carFleet.ts`): zehn eigene Fahrzeugklassen ohne echte
  Marken (Kleinwagen, Limousine, Kombi, SUV, Sport, Luxus, Transporter, Kastenwagen, Hochdachkombi, Pick-up) aus
  Querschnitts-Lofts: Radläufe, Scheinwerfer mit Projektoren, Tagfahrlicht, Blinker, Kühlergrill mit Chromleisten,
  Rückleuchten, Spiegel, Türfugen und Griffe, Scheibenwischer, Kennzeichen, Innenraum; Felgen mit Speichen und
  Reifen mit Flanke; Klarlack-/Metalliclack in realistischen Farben. Physik-Optik: Räder drehen und lenken
  (aus Gierrate), Federung nickt/neigt bei Bremsen, Beschleunigen und in Kurven, Brems- und Blinklicht, nachts
  Scheinwerfer. Zwei Detailstufen; Instanzen werden jedes Bild verdichtet (`count`), nur Sichtbares wird gezeichnet.
  Firmenwagen (`rooms/field.ts`) nutzen dieselben Karosserien mit Firmenbeschriftung.
- **Menschen** (`characters/human.ts`): geriggtes Modell + Animationsmixer; Proportionen eines normalen Menschen
  (Schultern/Oberarme radial verschlankt, Segmentränder fixiert, geglättete Form und Normalen), Kleidungsfarben je
  Körperregion mit Stoffstruktur, Falten-/Saumschatten und Gürtel; Körperbau (schlank … rundlich), Frauen/Männer,
  Kopf mit Gesicht, Frisur, Bart, Brille, Kopfbedeckung aus dem Baukasten (Augenblinzeln, Mund beim Sprechen);
  Gesten über der Animation (Telefonieren, Handy, Uhr, Umschauen, Paket tragen), Taschen mit Griffen, Rucksack,
  Becher; Clip-Tempo folgt der echten Geschwindigkeit. Kleidung nie hautfarben, Hose nicht gleich Oberteil.
  Fallback: Bis das Modell geladen ist (oder falls es fehlt) erscheinen die bisherigen Baukasten-Figuren.
- **Boden:** `pavementHeight()` (`data/city.ts`, rein): Passanten und Sitzende stehen auf der Gehwegoberkante, steigen
  weich über den Bordstein; Fotooberflächen für Fahrbahn und Gehwege (`usePhotoTextures` in `textures.ts`; Normal-
  und Rauheitskarte folgen der Einstellung „Detailkarten“).
- **Straßenleben:** Lieferfahrzeuge (Transporter, Kastenwagen, Hochdach) halten gelegentlich 18–32 s am rechten
  Fahrbahnrand (Blinker beim Heranfahren, dann Warnblinker); Nachfolgende überholen mit Seitenabstand, sobald die
  Gegenspur frei ist, bremsen bis dahin; der Lieferwagen fädelt erst wieder ein, wenn niemand neben ihm ist.
- **Leistung:** Verkehr ≈ 2,1 → ≈ 0,34 Mio. Dreiecke (Ladenstraße, Instanz-Verdichtung); Figuren mit fester Hüllkugel
  (außer Sicht nicht gezeichnet), Skelett-Animation ab 25 m jedes zweite, ab 45 m jedes dritte Bild, Schatten nur
  bis 32 m. Gesamt an der Ladenstraße ≈ 3,0 → ≈ 1,0 Mio. Dreiecke je Bild (inkl. Schattenpass).

**Getestet**
- `npm test` **137/137** – neu: Lieferhalte (50 und 80 Fahrzeuge, je 10 min): ≥ 5 Halte, keine Überschneidung, kein
  Rotlichtverstoß, längster Stillstand < 120 s. Typprüfung (beide Konfigurationen) und Build fehlerfrei.
- Im Spiel: Nahaufnahmen von Gehenden, Sitzenden, Paketträgern (Paket zwischen den Händen), Füße auf dem Pflaster,
  Fahrzeuge nah/fern, Warnblinker; Bildzeit an der Ladenstraße 4–6 ms (1280 × 720).

**Bekannte Punkte / Grenzen**
- Die Grundfigur bleibt ein Mannequin (CC0) mit Baukasten-Kopf – kein fotorealistischer Mensch; Haare sind Modelle,
  keine Strähnen. Fotorealistische Menschen bräuchten lizenzpflichtige Scans.
- Kein HDRI-Himmel: Der Tageszeit-Himmel ist prozedural (passt zu Sonnenstand und Wetter); ein festes HDRI würde den
  Tageslauf brechen.
- Autos parken nicht aktiv ein/aus (geparkte Autos stehen auf Grundstücken hinter dem Gehweg).
