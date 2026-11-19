# Migration auf Godot 4 – Fortschritt

Architektur und Plan: [ARCHITEKTUR_GODOT.md](ARCHITEKTUR_GODOT.md). Ausgangsversion: 1.8 (reine Vite/Three.js-Webanwendung).

## Status

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Bestandsaufnahme und Architektur | ✅ abgeschlossen (19.11.2026) |
| 2 | Absicherung (Git), Godot-Projekt, Kern-Gerüst, Verbindungs-Prototyp | ✅ abgeschlossen (19.11.2026) |
| 3 | Gemeinsame Spieldaten (Kern, Speichern in Datei, Synchronisation, Spielstand-Übernahme) | ✅ abgeschlossen (19.11.2026) |
| 4 | 3D-Welt in Godot (Firmengelände, Parkplatz, Stadt) | ✅ abgeschlossen (19.11.2026) |
| 5 | Third-Person-Spieler und Fahrzeuge | ✅ abgeschlossen (19.11.2026) |
| 6 | KI-Verkehr | ✅ abgeschlossen (19.11.2026) |
| 7 | GPS und Kundenaufträge in der Welt | offen |
| 8 | Kundenbesuche | offen |
| 9 | Mobile IT-Werkstatt im Transporter | offen |
| 10 | Grafik und Atmosphäre | offen |
| 11 | Windows-Release, Launcher, Auto-Update | offen |

## Phase 1 – Bestandsaufnahme und Architektur

**Erledigt**
- Gesamtes Projekt untersucht: Aufbau (Vite 6, TypeScript, Three.js, Zustand), Umfang je Bereich, Spielmechaniken,
  Speichersystem (IndexedDB, `SaveGame` v1), Stufe/XP, Aufträge, Finanzen, Lager, Fuhrpark, Personal,
  3D-/Grafikkomponenten, Release-Situation.
- Funktionsübersicht mit künftiger Zuständigkeit (Kern / Vite / Godot) in `ARCHITEKTUR_GODOT.md`, Abschnitt 1.3.
- Architektur entschieden: autoritativer **Spielkern** (Node, führt den bestehenden Store und alle Systeme
  unverändert aus) mit **einer** Spielstand-Datei; Godot und Vite-Oberfläche als Clients über eine lokale
  WebSocket-/HTTP-Schnittstelle (nur 127.0.0.1, mit Token).
- Migrationsplan mit Abnahmekriterien je Phase und Liste der Dateien, die erstellt/verändert werden.

**Wichtige Befunde**
- Die Spiellogik (`src/systems`, ~11.700 Zeilen) ist bereits ohne Browser lauffähig (61 Tests in Node) → wird
  wiederverwendet, nicht neu geschrieben.
- Die Oberfläche ruft ~190 Systemfunktionen direkt und synchron auf → Client-Modus „Vorhersage + Korrektur“ geplant.
- **Kein EXE- und kein Update-System vorhanden** → wird in Phase 11 neu aufgebaut (Empfehlung: Electron-Hülle).
- **Kein Git-Repository, Projekt liegt im OneDrive-Ordner** → vor Phase 2 absichern.
- Godot ist auf diesem Rechner nicht installiert; Node 24 und Git sind vorhanden.

**Geändert am bestehenden Projekt:** nichts (nur die beiden Dokumente neu angelegt).

**Getestet:** keine Codeänderung; Typprüfung, 61 Tests und Build waren zuletzt (Version 1.8) fehlerfrei.

## Phase 2 – Absicherung, Godot-Projekt, Spielkern-Gerüst, Prototyp

**Erledigt**
- **Absicherung:** Git-Repository angelegt (`main`), `.gitignore` ergänzt (`graphify-out`, `.core-dist`,
  `godot/.godot/`, `godot/build/`), `.gitattributes` (einheitlich LF). Stand 1.8 als Commit `853b3de` gesichert.
  Migrationsarbeit auf dem Zweig `godot-migration`.
- **Godot 4.7.2** (aktuelle stabile Version, offizieller Download, SHA-512 geprüft) unter
  `C:\Users\RN\Tools\Godot` – außerhalb von OneDrive. Exportvorlagen (1,2 GB) erst in Phase 11.
- **Simulationskette ausgelagert:** `src/core/simulation.ts` (Tages-/Monatsverarbeitung, Tickets, Personal,
  Lieferungen, Termine, Besucher, Geräte, Keller, Ziele, Erfolge) – genutzt vom Browser-Spiel und vom Kern, damit
  die Spielregeln nur einmal existieren. Verhalten unverändert.
- **Spielkern** `core/` (Node, ohne neue Abhängigkeiten):
  - `server.ts` – lädt/erzeugt den Spielstand, führt Store + Simulationskette aus, Spieluhr (läuft nur, solange Godot
    spielt), Autosave alle 120 s, HTTP (`/health`, `/save/export` mit Token), WebSocket `/ws` (nur 127.0.0.1)
  - `ws.ts` – schlanker WebSocket-Server (RFC 6455)
  - `sync.ts` – Patches nach geänderten Teilbereichen
  - `storage.ts` – Spielstand `%APPDATA%\ITCompanySimulator\saves\slot-1.json` (Version 2), atomar, 5 Sicherungen;
    `core.json` mit Port und Token für Godot
  - Freigabeliste Phase 2: `core.ping`, `core.save`, `company.addTransaction`
  - Build `vite.core.config.ts`, Skripte `npm run core` / `npm run core:build`
- **Godot-Projekt** `godot/`: `project.godot`, Autoload `scripts/autoload/core_client.gd` (Verbindung, Token,
  Wiederverbindung, Zustandsspiegel, `call_core()`, Uhr, Pose, Geld-/Zeitformat), Prototyp-Szene
  `scenes/main.tscn` + `scripts/main.gd` (seit Phase 4: `prototype.tscn`/`prototype.gd`) (Kapital live, Testbuchung, Spieluhr-Schalter, Selbsttest `-- --selftest`).

**Getestet**
- `npm test`: **62/62** – neu `tests/core.test.ts`: startet den Kern als Prozess, falsches Token abgewiesen,
  Godot- und UI-Client erhalten denselben Zustand, nicht freigegebene Funktion abgelehnt, Buchung über den Kern
  erscheint als Patch beim anderen Client, Uhr läuft nur bei aktivem Godot, Speichern + Neustart → Stand und
  Spielerposition erhalten.
- Godot 4.7.2: Projekt importiert ohne Fehler; **Selbsttest gegen den echten Kern bestanden** (verbunden,
  Kapital 5.000 € gelesen, Kernaufruf +100 €, Patch empfangen → 5.100 €); Einzelbild der Prototyp-Szene geprüft.
- Web-Version: Typprüfung und Build fehlerfrei; im Testserver Tageswechsel mit Strombuchung, neue Anfragen und
  Besucher (Simulationskette läuft wie vorher), keine Konsolenfehler.

**Nachtrag – Entscheidungen vom 19.11.2026**
- `@types/node` 24 als Entwicklungsabhängigkeit aufgenommen (nur Typen). Neue `tsconfig.node.json` prüft `core/`,
  `tests/` und die Vite-Konfigurationen mit Node-Typen; `src/` bleibt ohne Node-Typen (`"types": ["vite/client"]`).
  `npm run typecheck` (und damit `npm run build`) prüft beide – fehlerfrei, ohne Codeänderung.
- Das Projekt **bleibt im OneDrive-Ordner** (Weiterarbeit am zweiten PC). Godot selbst liegt außerhalb unter
  `%USERPROFILE%\Tools\Godot` und wird je PC eingerichtet. Der Importcache `godot/.godot/` wird von OneDrive
  mitsynchronisiert; das ist unkritisch (Godot erzeugt ihn bei Bedarf neu).
- Neue Skripte: `scripts/setup-godot.ps1` (lädt Godot 4.7.2 vom offiziellen Release, prüft die SHA-512-Prüfsumme,
  verwirft veränderte Downloads) und ein Startskript (seit Phase 4 `scripts/godot.mjs`: startet Spiel oder Editor,
  warnt, wenn der Kern nicht läuft). npm-Skripte: `godot:setup`, `godot`, `godot:editor`.
- Die Frage „Oberfläche im Spiel: zweites Fenster oder Webansicht in Godot“ wird mit Phase 3 (Client-Modus der
  Oberfläche) geprüft.

**So startest du den Prototyp**
1. Kern starten: `npm run core` (bleibt geöffnet; Strg+C speichert und beendet).
2. Godot: `npm run godot` (Spiel) oder `npm run godot:editor` (Editor, dann F5).

**Am zweiten PC (zu Hause)**
1. Node.js 24 installieren und den OneDrive-Ordner vollständig synchronisieren lassen.
2. Im Projektordner einmalig `npm install` und `npm run godot:setup`.
3. Wie oben starten. Der Spielstand des Kerns liegt je PC unter `%APPDATA%\ITCompanySimulator` (nicht in
   OneDrive); zum Übertragen „Spielstand exportieren“ und am anderen PC importieren (Phase 3).


## Phase 3 – Gemeinsame Spieldaten

**Erledigt**
- **Funktionsregister** `core/api.ts`: wird automatisch aus allen Systemmodulen (`src/systems/**`) und den
  Store-Aktionen gebildet – **416 Funktionen** (Name `<Pfad>.<Export>`, z. B. `repair/devices.performRepair`,
  `store.addInventory`, `core.save`). Gesperrt: Simulationskette (`process…`, `checkMissions` …), Laden/Neues Spiel,
  Uhr, Modus, Klassen sowie die Module audio/save/items. Der Phase-2-Name `company.addTransaction` gilt weiter.
- **Client-Modus der Vite-Oberfläche** („Vorhersage + Korrektur“):
  - `vite.hybrid-plugin.ts` gibt Oberfläche/Welt statt eines Systemmoduls einen Stellvertreter, der jede
    exportierte Funktion umhüllt – **keine der ~190 Aufrufstellen musste geändert werden**. Ohne Kern ist die Hülle
    eine reine Durchreichung; die Web-Version verhält sich wie bisher.
  - `src/net/hybrid.ts`: Ändert ein Aufruf den gespeicherten Zustand, wird er mit den dabei gezogenen
    Zufallszahlen und dem Zeitstempel an den Kern weitergeleitet. Der Kern spielt ihn damit nach und kommt zum
    **selben Ergebnis inklusive IDs** (geprüft mit Bewerbern einer Stellenanzeige). Reine Abfragen werden nicht
    gesendet; Store-Aktionen aus der Oberfläche (`gameStore.getState().addInventory(…)`) ebenfalls weitergeleitet;
    Aufrufe mit Funktionsargument übertragen ersatzweise den geänderten Teilbereich (`core.applyState`).
  - `src/net/client.ts`: Verbindung (`?core=PORT#token=…`), lokaler Store als Spiegel, Patches werden während
    offener Aufrufe gesammelt (der Kern sendet nach einem Aufruf erst den Patch, dann das Ergebnis); lehnt der Kern
    ab oder fehlt eine Bestätigung, wird der vollständige Zustand neu angefordert (`resync`).
  - `Game.ts`: im Client-Modus keine eigene Simulation, kein Browser-Speicher, Uhr vom Kern (die Oberfläche meldet
    nur, ob gespielt wird), Speichern = `core.save`, Meldungen aus dem Kern (Simulation, Godot) werden angezeigt.
- **Spielstand-Übernahme**: Web-Version mit „Spielstand exportieren“ (Startbildschirm, Pausemenü) und
  „Spielstand importieren …“ (Startbildschirm). Der Kern übernimmt Version 1 → 2 (`convertSave`): Datei in
  `%APPDATA%\ITCompanySimulator\saves\import\` (beim Start), `POST /save/import` (Token) oder aus der Oberfläche
  im Client-Modus. Der vorherige Stand bleibt als Sicherung erhalten; alle Clients erhalten einen `snapshot`.
  Die Spielerposition der Three.js-Welt wird nicht übernommen (Start am Firmeneingang).
- **Kern**: Uhr ausgelagert (`core/clock.ts`), Nachricht `resync` → `snapshot`, Meldungen eines Aufrufs der
  Oberfläche gehen nicht doppelt an sie zurück; die Uhr läuft, solange Godot **oder** die Oberfläche meldet, dass
  gespielt wird (Menüs halten die Uhr wie bisher nicht an).
- **Godot**: `snapshot` wird verarbeitet; Prototyp-Szene zeigt den SSD-Lagerbestand und hat „SSD verbauen“;
  Selbsttest erweitert.
- **JSON-Schemas** `shared/schemas/protocol.schema.json` (alle Nachrichten) und `save.schema.json`.
- Zwei Systemmodule (`staff/staff.ts`, `server/incidents.ts`) merkten sich `Math.random` beim Laden – auf Aufruf zur
  Laufzeit umgestellt (Verhalten unverändert), damit der Kern den Zufall nachspielen kann.

**Getestet**
- `npm test`: **69/69** (zweimal wiederholt, stabil). Neu: `tests/core-api.test.ts` (Register, Nachspielen mit
  identischem Ergebnis, Beobachter verschieben den Zufall nicht, Abfragen/Store-Aktionen/Funktionsargumente,
  Übernahme Version 1 ↔ 2, Schema gültig/ungültig, statische Prüfung auf gemerktes `Math.random`); in
  `tests/core.test.ts` ein zweiter Ablauf mit echtem Kernprozess: Import beim Start, Oberfläche im Client-Modus,
  **SSD-Beispiel in beide Richtungen**, Patch vor Ergebnis, Bewerber mit gleichen IDs ohne Korrektur, Korrektur bei
  Ablehnung, Import per HTTP (Token, Fehlerfall, Sicherung), `resync`, alle Kernnachrichten schemakonform.
- Godot 4.7.2: Selbsttest gegen den echten Kern bestanden (Buchung; SSD eingelagert und verbaut, Lager 0 → 1 → 0).
- Browser (Testserver 5180): Web-Version ohne Kern unverändert (Stellvertreter geladen, Uhr läuft, keine Fehler);
  Client-Modus: Stand des Kerns übernommen, SSD-Kauf in der Oberfläche sofort sichtbar und vom Kern bestätigt
  (keine Korrektur), SSD-Verbau „aus Godot“ sofort in der Oberfläche, Uhr läuft im Firmenmenü über den Kern,
  keine Konsolenfehler. Typprüfung (beide Konfigurationen) und Build fehlerfrei.

**Bekannte Punkte / Grenzen**
- Die Oberfläche im Client-Modus ist noch die vollständige Web-Version (3D-Welt + Menüs). Die 3D-Welt der
  Oberfläche zeigt Gegenstände, die Godot bewegt, erst nach dem Neuladen; das entfällt, wenn die Welt in Godot liegt.
- Neues Spiel/Spielstand löschen ist im Client-Modus gesperrt (Hinweis); dafür Import oder Spielstand-Datei des Kerns.
- Ein Patch, der einen vorhergesagten Teilbereich aus anderem Grund enthält, gilt als Bestätigung (sehr selten,
  der nächste Patch gleicht ohnehin ab).
- Offen aus Phase 2: zweites Fenster oder Webansicht in Godot für die Oberfläche → Entscheidung in Phase 4/5.

**So probierst du es aus**
1. `npm run core` – der Kern gibt den Link für die Oberfläche aus (`http://localhost:5173/?core=47811#token=…`).
2. `npm run dev` und den Link öffnen → „Fortsetzen“; die SSD-Szene startet mit
   `node scripts/godot.mjs res://scenes/prototype.tscn` (seit Phase 4 startet `npm run godot` die Welt).
3. In der Oberfläche beim Großhandel eine „NVMe-SSD 500 GB“ kaufen → Godot zeigt den Lagerbestand sofort;
   in Godot „SSD verbauen“ → das Lager in der Oberfläche sinkt sofort.
4. Alten Browser-Spielstand übernehmen: in der Web-Version (ohne `?core`) „Spielstand exportieren“, dann im
   Client-Modus „Spielstand importieren …“ – oder die Datei nach `%APPDATA%\ITCompanySimulator\saves\import\` legen
   und den Kern starten.

## Phase 4 – 3D-Welt in Godot

**Erledigt**
- **Welt als gemeinsame Daten** (eine Quelle für Godot, Kern und Tests):
  - `src/data/building.ts`: Firmengebäude **1:1 nach dem Grundriss der Web-Version** – 13 Räume (Hauptgebäude +
    Anbau Ost) mit Bodenbelag, 27 Wände mit allen Tür-, Fenster- und Glasöffnungen, Außen-/Innenwände, Vorplatz,
    Hecken, Firmenparkplatz mit Stellplätzen, neue Einfahrt zur Straße, Firmenschild. Türen zu Ausbauflächen sind als
    solche gekennzeichnet.
  - `src/data/city.ts`: Stadt mit **Straßengraph** (24 Kreuzungen, 38 Abschnitte, 10 benannte Straßen) inkl.
    Routenlänge (Dijkstra) als Grundlage für Verkehr (Phase 6) und GPS (Phase 7); 15 Blöcke in fünf Vierteltypen
    (Firma, Gewerbe, Wohnen, Geschäfte, Park); **117 Gebäude** (Einfamilien-/Mehrfamilienhäuser mit Satteldach,
    Geschäfts- und Bürohäuser, Hallen), 138 Bäume, 152 Laternen, 24 Straßenschilder; **ein Grundstück je Kunde**
    (Adresse, Gebäude nach Standorttyp, Stellplätze, Eingang, Schild, Zufahrt im Straßennetz). Maßstab: Fahrstrecke
    ≈ 40 m je km der bisherigen Entfernungen (Bäckerei 4 km ≈ 150 m … Rhein-Logistik 14 km ≈ 570 m).
  - Alles deterministisch erzeugt (fester Seed). Export: `npm run world:export` → `shared/data/world.json` und
    Kopie `godot/data/world.json` (Godot liest nur im Projektordner); ein Test meldet, wenn der Export veraltet ist.
- **Godot-Welt** (`godot/scripts/world/`):
  - `world_kit.gd`: Baukasten – sammelt Quader/Flächen/Dächer **je Material zu einem Mesh** (57 Meshes statt
    Tausender Objekte), prozedurale Materialien mit Welt-Triplanar-Texturen (Putz, Fassaden mit Fensterraster je
    Gebäudetyp, Asphalt, Pflaster, Rasen …), keine externen Dateien.
  - `world_builder.gd`: Gebäude (Wände mit Brüstungen, Stürzen, Glas; Böden; Decke; Flachdach mit Attika;
    Raumleuchten; Vordach; Firmenschild), Firmengelände, Straßen mit Gehwegen, Bordsteinen, Mittellinien,
    Zebrastreifen an allen Kreuzungen, Stadtgebäude, Kundengrundstücke mit Stellplätzen und Namensschild, Bäume und
    Laternen als MultiMesh, Straßennamenschilder; **Kollision** für Wände (Türen offen, Fenster/Glas zu), Hecken,
    Gebäude, Bäume, Laternen, Schilder.
  - **Ausbauflächen aus dem Spielstand:** Türen nicht angemieteter Flächen sind geschlossen („Nicht angemietet ·
    im Firmenmenü anmieten“) und öffnen sich, sobald `expansion.rooms` im Kern die Fläche enthält.
  - `walker.gd`: Testfigur in Ich-Perspektive (laufen, rennen, springen, Flugmodus F) – die Third-Person-Figur
    folgt in Phase 5. `world_main.gd`: Himmel, Sonne mit Schatten, Anzeige (Kern, Geld, Uhrzeit, Raum/Straße,
    FPS/Draw Calls), Spieluhr läuft beim Spielen, Position 2×/s an den Kern (wird gespeichert und beim Start
    übernommen), Grafikstufen `--gfx=low|medium|high`.
  - Hauptszene ist jetzt `scenes/world.tscn`; die SSD-Szene heißt `scenes/prototype.tscn`.
- **Start/Tests:** `scripts/godot.mjs` ersetzt `start-godot.ps1` (PowerShell verschluckte das `--` vor
  Godot-Parametern): `npm run godot`, `godot:editor`, `godot:worldtest`, `godot:bench`.

**Getestet**
- `npm test`: **75/75** – neu `tests/world.test.ts`: Export aktuell; Räume = `layout.ts`; Wände/Öffnungen
  stimmig; Außenhülle geschlossen mit genau einem Eingang; **Begehbarkeit per Raster-Flutfüllung** (alle Räume
  erreichbar, Ausbauflächen nur nach Anmietung, Ausgang nach draußen); Straßennetz zusammenhängend; jeder Kunde mit
  Grundstück im Block, Fahrstrecke 34–46 m je km und Reihenfolge der Entfernungen erhalten; Gebäude ohne
  Überschneidungen, nicht auf Straße/Firmen-/Kundengrundstück; Laternen auf dem Gehweg.
- `npm run godot:worldtest` (Godot, Physik): **11/11** – Eingang begehbar, Glaswand stoppt; Außenwand und Fenster
  blockieren; Anbau gesperrt → nach Anmietung begehbar; Hecke blockiert, Heckenlücke → Parkplatz → Einfahrt →
  Gewerbestraße; Stadtgebäude und Kundengebäude blockieren; Boden trägt überall.
- Mit echtem Kern: Prototyp-Selbsttest weiter grün; die Welt meldet die Spielerposition, der Kern speichert sie.
- Web-Version: Typprüfung, Build, Kurztest im Browser (Spiel, Uhr, keine Fehler) – unverändert.

**Leistung** (`npm run godot:bench`, AMD Radeon integriert, 1600×900, VSync 60; je Blickpunkt 2 s; Aufbau der
Welt 15–45 ms; 98–205 Draw Calls; ≈150 Tsd. Dreiecke inkl. Schatten; Videospeicher ≈330 MB):

| Stufe | Empfang | Flur | Eingang | Parkplatz | Straße | Kreuzung | Überblick |
|---|---|---|---|---|---|---|---|
| low (ohne SSAO/Glow, FXAA) | 46 | 35 | 59 | 60 | 60 | 60 | 60 |
| medium (Standard: Glow, FXAA, 2 Schattenstufen) | 50–54 | 38–40 | 57 | 57 | 59 | 59 | 60 |
| high (SSAO, MSAA 4×, 4 Schattenstufen) | 28 | 23 | 33 | 31 | 36 | 33 | 42 |

Bei 1280×720 erreicht „medium“ 57–60 FPS an allen Blickpunkten. Raumleuchten sind auf die Raumgröße begrenzt und
blenden ab 30 m aus (vorher kosteten sie auch draußen ~10 FPS). Schwachstelle: der Blick durch den Flur bei hoher
Auflösung (große Glasflächen) – Optimierung mit Occlusion Culling/LOD in Phase 10.

**Bekannte Punkte / Grenzen**
- Innenräume ohne Möbel und Geräte (die Einrichtung kommt mit den Interaktionen der folgenden Phasen); Keller nicht
  enthalten (eigener Zugang über die Kellertreppe, später).
- Die Eingangstür ist eine offene Öffnung (Schiebetür mit Animation in Phase 5/8); Innentüren ebenfalls offen.
- Die Stadt ist flach (Gehwege nur optisch erhöht); Fahrzeuge brauchen in Phase 5 Kollision mit Bordsteinen nicht.
- Blockinnenflächen sind Rasen; mehr Details (Höfe, Zäune, Spielplätze) gehören zu Phase 10.
- Leistungswerte über der Bildwiederholrate werden als ungültig markiert (Fenster verdeckt).

**So probierst du es aus**
1. `npm run core`, dann `npm run godot` → Start vor dem Firmeneingang. Klick = Steuerung, WASD/Umschalt/Leertaste,
   F = Flugmodus (E/Q hoch/runter), Esc = Maus frei.
2. Im Firmenmenü der Oberfläche (Client-Modus) eine Ausbaufläche anmieten → die Tür im Anbau öffnet sich in Godot.
3. `npm run godot:worldtest` (Begehbarkeit), `npm run godot:bench` (Leistung; mit `-- --gfx=low` usw.).

## Phase 5 – Third-Person-Spieler und Fahrzeuge

**Erledigt**
- **Spielfigur** (`godot/scripts/world/player.gd`, ersetzt die Testfigur aus Phase 4): Third-Person-Figur aus
  Grundkörpern im Firmenpolo mit Laufanimation (Beine/Arme schwingen mit dem Tempo, Sprunghaltung, Tragehaltung);
  laufen, rennen (Umschalt), springen; Bewegung relativ zur Kamera, die Figur dreht sich in Laufrichtung.
  Kamera am SpringArm: Maus dreht, Mausrad zoomt (1,4–7 m), rückt an Wänden automatisch heran (kein Blick durch
  Wände in Innenräumen). Flugmodus (F) bleibt für den Überblick.
- **Interaktion (E):** nächstes bedienbares Objekt vor der Figur (Gruppe `interactable`), Hinweis unten in der Mitte
  („E – Tür öffnen“, „E – einsteigen (Transporter, K-NX 107)“, „E – Karton aufheben“).
- **Türen** (`door.gd`): Schiebetür am Eingang öffnet automatisch, sobald jemand davorsteht, und schließt wieder;
  14 Drehtüren innen öffnen mit E (weg von der Figur). Türen zu Ausbauflächen sind abgeschlossen, solange die Fläche
  im Kern nicht angemietet ist („Abgeschlossen – Fläche im Firmenmenü anmieten“), danach normale Türen. Türtyp steht
  in den Weltdaten (`door: 'sliding' | 'hinged' | 'none'`; Durchgänge über 1,4 m bleiben offen).
- **Tragen** (`carriable.gd`): fünf Kartons (Werkstatt, Empfang, Parkplatz) – aufheben, tragen (langsamer, Arme
  vorn), ablegen. Noch ohne Bezug zum Lager des Kerns (Lieferungen/Kundengeräte in späteren Phasen).
- **Fahrzeuge** (`vehicle.gd`, `VehicleBody3D` mit vier gefederten Rädern): Modell nach Fahrzeugtyp aus dem Kern
  (Maße, Farbe, Kennzeichen, Firmenbeschriftung, Scheinwerfer/Rückleuchten); Gas, Bremse, Rückwärtsgang nach dem
  Halt, geschwindigkeitsabhängige Lenkung, Handbremse, ≈ 60 km/h Höchstgeschwindigkeit in der Stadt; weiche
  Verfolgerkamera; Geschwindigkeit in der Anzeige.
- **Fuhrpark aus dem Kern:** `state.fleet.vehicles` wird gespiegelt – gekaufte Fahrzeuge erscheinen auf ihrem
  Firmenstellplatz (bzw. auf dem Stellplatz des Kunden, wenn `at` ein Kunde ist; belegte Plätze → Ausweichplätze am
  Straßenrand), verkaufte verschwinden. Einsteigen an der Fahrertür, Aussteigen an einer freien Stelle
  (Fahrerseite, sonst Beifahrerseite/hinten).
- **Neue Kernfunktion** `field/fieldservice.parkVehicle(id, x, z, heading)`: speichert die Parkposition nach dem
  Aussteigen (nur Position/Ausrichtung, nicht den Standort `at`; Werte geprüft). Ausrichtung wie in der Web-Version
  (`heading`, Vorwärts = (−sin h, −cos h); Godot dreht das Fahrzeug um heading + π, da `VehicleBody3D` nach +Z fährt).
- Während der Fahrt meldet Godot die Fahrzeugposition mit `vehicleId` an den Kern (Spielerpose).

**Getestet**
- `npm test`: **76/76** (neu: `parkVehicle` speichert Position, normalisiert den Winkel, lässt `at` unverändert,
  lehnt ungültige Werte/Fahrzeuge ab; Weltdaten mit Türtypen).
- `npm run godot:worldtest`: **27/27** (mit Kern 28/28, zusätzlich „Parkposition gespeichert“) – zusätzlich zu Phase 4: Schiebetür öffnet/schließt automatisch; geschlossene
  Drehtür blockiert, mit E geöffnet, Figur geht ins Labor; Anbau-Tür abgeschlossen (Hinweis), nach Anmietung
  aufschließbar; Karton aufheben/tragen/ablegen; Fuhrpark erscheint (Firmenstellplatz, Kundenstellplatz); Einsteigen
  mit E; Gas (≈ 33 m in 3 s, 60 km/h), Lenken (≈ 44°), Bremsen von 61 km/h bis zum Stillstand (≈ 1,9 s), danach
  rückwärts; Aussteigen neben dem Fahrzeug.
- **Abnahme mit echtem Kern:** Transporter im Kern gekauft → erscheint in Godot auf dem Firmenstellplatz
  (12,6 / −1,9) → einsteigen, fahren, bremsen, aussteigen → Parkposition im Kern gespeichert.
- Leistung (`npm run godot:bench`, 1600×900, „medium“): wie Phase 4 – 50 / 39 / 58 / 60 / 60 / 60 / 60 FPS
  (Empfang / Flur / Eingang / Parkplatz / Straße / Kreuzung / Überblick); einzelne Läufe direkt nach dem Start
  liegen 10–15 FPS darunter (Grafikkarte taktet hoch). Videospeicher ≈ 220 MB.

**Bekannte Punkte / Grenzen**
- Figur und Fahrzeuge sind aus Grundkörpern gebaut (bewusst ohne externe Modelle); bessere Modelle/Animationen
  gehören zu Phase 10.
- Fahrzeuge kollidieren nicht mit Bordsteinen (Stadt flach); Fahrten zum Kunden lösen noch keine Ankunft im Kern aus
  (Phase 7: GPS und Aufträge – ersetzt die bisherige Fahrt mit Zeitsprung).
- In der Web-Version (Three.js-Welt) steht ein in Godot umgeparktes Fahrzeug an derselben Koordinate – außerhalb des
  alten Firmenparkplatzes kann es dort außerhalb der Karte liegen. Die Web-Welt ist nicht mehr Ziel der Entwicklung.
- Tür-Zustände (offen/zu) und Kartons werden nicht gespeichert (rein visuell).

**So probierst du es aus**
1. `npm run core`, `npm run godot` → Klick, dann WASD/Maus; E an Türen, Kartons, Fahrzeugen.
2. In der Oberfläche (Client-Modus) ein Fahrzeug kaufen → es steht sofort auf dem Firmenparkplatz in Godot.
3. Einsteigen (E an der Fahrertür), W/S/A/D, Leertaste Handbremse, E aussteigen.

## Phase 6 – KI-Verkehr

**Erledigt**
- **Verkehrsnetz als Daten** (`src/data/traffic.ts`, Export in `world.json` → `traffic`): aus dem Straßengraph
  abgeleitet – 76 Fahrspuren (Rechtsverkehr, je Richtung ein Streifen, Spurmitte 2 m rechts der Straßenmitte,
  Haltelinie vor dem Zebrastreifen), 176 Abbiegewege durch die Kreuzungen (geradeaus/rechts/links als Kurven, kein
  Wenden), **Konflikte** je Kreuzung (Wege, die sich kreuzen, zu nahe kommen oder in dieselbe Spur münden) mit
  **Vorrang** geradeaus/rechts vor links, **20 Ampelkreuzungen** (alle mit 3–4 Armen; zwei Phasen Ost-West/Nord-Süd:
  14 s Grün, 3 s Gelb, 2 s Räumzeit; Versatz je Kreuzung), Ecken ohne Ampel.
- **Verkehrssimulation** (`godot/scripts/world/traffic.gd`), kinematisch statt Fahrphysik (stabil, günstig):
  - Abstand halten nach dem *Intelligent Driver Model* (Wunschtempo 50 km/h, Kurven langsamer, Zeitlücke 1,3 s,
    Mindestabstand 2,5 m), Halt an der Haltelinie, Gelb: halten, wenn möglich.
  - **Einfahrt in eine Kreuzung** nur bei Freigabe: Ampel, alle Konfliktwege frei, Vorrangverkehr nicht im Anflug,
    hinter der Kreuzung Platz („Kreuzung nicht blockieren“). Die Kreuzung wird im Moment der Entscheidung
    **reserviert** (bis das Heck sie verlassen hat) – so können zwei Fahrzeuge nie gleichzeitig einfahren.
  - Linksabbieger räumen bei Gelb, wenn sie an der Haltelinie warten (wie im echten Verkehr); stehender
    Gegenverkehr hält sie nicht auf; wer lange wartet, fährt, sobald die Kreuzung frei ist (kein Aushungern).
  - **Hindernisse:** Spielfigur und alle Firmenfahrzeuge (auch der selbst gefahrene Transporter). Der Verkehr bremst
    davor oder **weicht nach links aus** (bis 2,4 m), wenn der Gegenverkehr frei ist; sonst wartet er.
  - Jedes KI-Fahrzeug hat einen Kollisionskörper – Figur und Firmenwagen fahren nicht hindurch.
  - Optik per MultiMesh (Karosserie in 8 Farben, Kabine, Ampelmasten/-gehäuse, Ampellichter mit Phasenfarben) –
    wenige Draw Calls unabhängig von der Anzahl.
  - Anzahl je Grafikstufe: low 25, medium 50, high 70 (`--traffic=N`, `--traffic-seed=N`).
- Testpositionen für Fahrten auf die richtige Spur gelegt (Gewerbestraße Richtung Osten: z = −12).

**Getestet**
- `npm test`: **80/80** – neu `tests/traffic.test.ts`: Spuren rechts der Mitte mit Haltelinie; Abbiegewege
  verbinden Spurende/-anfang, kein Wenden; jede Spur hat Zu- und Abfahrt, **jede Spur von jeder erreichbar**; an
  4-armigen Kreuzungen geradeaus/rechts/links, Rechtskurve enger als Linkskurve; Konflikte symmetrisch, kein
  gegenseitiges Warten, Linksabbieger warten auf Gegenverkehr, gleiche Zielspur ist Konflikt; Ampeln: nie beide
  Achsen frei, 14 s Grün je Achse, Masten nicht in Gebäuden, Phasen versetzt.
- `--traffictest` (Godot, 10 Minuten Verkehr synchron gerechnet, Überschneidungsprüfung mit orientierten
  Rechtecken): **9/9** – keine Überschneidungen, keine Rotlichtverstöße, jedes Fahrzeug kommt voran, Durchschnitt
  ≈ 20 km/h, kein Stillstand über 90 s; Fußgänger auf der Spur nie berührt (≥ 1,3 m), Fahrzeug weicht aus und fährt
  weiter; am abgestellten Firmenwagen vorbei ohne Berührung.
- Robustheit: je 3 verschiedene Startbelegungen mit **36, 50 und 80 Fahrzeugen** sowie 2 mit **120 Fahrzeugen** –
  alle ohne Überschneidung/Rotlichtverstoß, längstes Warten ≤ 62 s. Rechenzeit 0,4 ms (50) bis 1,4 ms (120) je
  Simulationsschritt.
- Unterwegs gefundene und behobene Fehler: Fahrzeuge hielten 2,8 m vor der Haltelinie (IDM-Mindestabstand) – die
  Wartebedingungen griffen nie; Linksabbieger warteten auf stehenden Gegenverkehr (bis 360 s); Wettlauf zweier
  Fahrzeuge bei gleichzeitiger Freigabe (→ Reservierung bei der Entscheidung).
- `npm run godot:worldtest` weiter **27/27** (ohne Verkehr), Web-Version unverändert (Build fehlerfrei).
- Leistung (1600×900, „medium“, 50 KI-Fahrzeuge): 52 / 38 / 60 / 59 / 60 / 60 / 60 FPS (Empfang / Flur / Eingang /
  Parkplatz / Straße / Kreuzung / Überblick) – der Verkehr kostet praktisch nichts.

**Bekannte Punkte / Grenzen**
- KI-Fahrzeuge sind einfache Kastenformen (bessere Modelle in Phase 10); keine Blinker/Bremslichter, keine
  Fußgänger als KI.
- Rammt der Spieler ein KI-Fahrzeug, bleibt dieses unbeeindruckt stehen (kinematisch); kein Schaden/Unfallsystem.
- Ein Fahrstreifen je Richtung: Überholen nur als Ausweichen um Hindernisse, nicht zwischen KI-Fahrzeugen.
- Der Verkehr läuft immer (nicht an die Spieluhr gekoppelt); Tageszeit-abhängige Dichte kommt mit Phase 10.

**So probierst du es aus**
1. `npm run godot` → in einen Firmenwagen steigen und auf die Gewerbestraße fahren (rechte Spur!).
2. Vor einem KI-Fahrzeug anhalten oder als Fußgänger auf die Straße gehen → es bremst oder weicht aus.
3. Prüfung: `node scripts/godot.mjs --headless -- --traffictest` (optional `--traffic=80 --traffic-seed=2`).

## Nächste Schritte (Phase 7 – GPS und Kundenaufträge in der Welt)

1. Minimap mit Straßen, Position, Ziel; Route über den Straßengraph (A*), Entfernung, Neuberechnung.
2. Außendienstauftrag → GPS-Ziel = Grundstück des Kunden; Ankunft auf dem Kundenstellplatz meldet der Kern
   (ersetzt die bisherige Fahrt mit Zeitsprung `travel`), Fahrtkosten nach gefahrener Strecke.
