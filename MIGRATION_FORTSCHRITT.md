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
| 7 | GPS und Kundenaufträge in der Welt | ✅ abgeschlossen (19.11.2026) |
| 8 | Kundenbesuche | ✅ abgeschlossen (19.11.2026) |
| 9 | Mobile IT-Werkstatt im Transporter | ✅ abgeschlossen (19.11.2026) |
| 10 | Grafik und Atmosphäre | ✅ abgeschlossen (19.11.2026) |
| 11 | Windows-Release, Launcher, Auto-Update | ✅ abgeschlossen (19.11.2026) |
| N1 | Erweiterung: Nachtsystem, illegaler Geschäftszweig, dynamische Gebäudesicherheit | ✅ umgesetzt (21.11.2026) – siehe Abschnitt am Ende |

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

## Phase 7 – GPS und Kundenaufträge in der Welt

**Erledigt**
- **Routenplanung** (`godot/scripts/world/gps.gd`): A* (`AStar3D`) über den Straßengraph der Weltdaten; Route von der
  aktuellen Position (Fahrzeug oder Figur) über den nächsten Straßenpunkt und die Kreuzungen zur Zufahrt des Ziels.
  Routenlängen identisch mit `routePath()`/`routeLength()` in `src/data/city.ts`. Restlänge und Abstand zur Route
  per Projektion auf die Polylinie; Anzeige auf der rechten Fahrspur.
- **Minikarte** (`minimap.gd`): 2D gezeichnet (kein zweites 3D-Rendering) – Straßen, Firmengelände,
  Kundengrundstücke, Route, Ziel und eigene Position mit Blickrichtung. Klein unten rechts in Fahrtrichtung
  ausgerichtet, groß (Taste M) als Stadtplan mit fester Ausrichtung.
- **Navigation** (`navigation.gd`): Ziele = Kunden mit angenommenem Außendienstauftrag (aus `tickets` im Kern) und
  die Firma; N wechselt das Ziel. Routenband auf der Straße, Anzeige „Ziel · Adresse · Entfernung“, **Neuberechnung**
  ab 20 m Abweichung. Nach der Ankunft beim Kunden wird automatisch die Firma das nächste Ziel.
- **Abfahrt/Ankunft ohne Teleport:** Verlässt das gefahrene Fahrzeug Firmengelände bzw. Kundengrundstück, meldet
  Godot `field/fieldservice.departVehicle` (Standort „unterwegs“). Hält es auf dem Grundstück eines Ziels
  (≤ 2 km/h, 0,8 s), meldet Godot `arriveVehicle(id, ziel, meter)` mit der gefahrenen Strecke. Der Kern bucht die
  Fahrtkosten nach Strecke (40 m ≙ 1 km), setzt Fahrzeug und Spieler an den Standort und startet die Arbeitszeit
  beim Kunden (`onsite.arrivedAt`). Die Spielzeit läuft während der Fahrt normal – kein Zeitsprung.
- **Alte Fahrt mit Zeitsprung im Hybrid-Spiel gesperrt** (Nachtrag 19.11.2026): `field/fieldservice.travel` ist im
  Kern nicht mehr aufrufbar (`HYBRID_DENY` in `core/api.ts`); die Three.js-Welt der Oberfläche zeigt im Client-Modus
  statt der Zielauswahl den Hinweis, in Godot selbst zu fahren. Die reine Web-Version (ohne Kern) behält ihre Fahrt
  unverändert.
- **Startskript** `scripts/godot.mjs` findet Godot jetzt auch, wenn es per `winget install GodotEngine.GodotEngine`
  installiert wurde (zweiter PC); weiterhin zuerst `%USERPROFILE%\Tools\Godot` und `GODOT_EXE`.

**Getestet**
- `npm test`: **82/82** (u. a. `tests/fieldservice.test.ts`: Abfahrt/Ankunft, Kosten nach Strecke, Ankunft startet
  Arbeitszeit, Fehlerfälle; `tests/core-api.test.ts`: `travel` gesperrt, Abfahrt/Ankunft freigegeben). Typprüfung
  (beide Konfigurationen) und Build fehlerfrei.
- `--gpstest` ohne Kern: **10/10** – Ziel aus dem Auftrag, Routenlängen wie im Straßennetz (Abweichung 0,04 m), Route
  zum Kunden (6 Punkte, 175 m), Minikarte zeigt die Route, Neuberechnung nach 40 m Abweichung, ein Autopilot fährt
  mit echter Fahrphysik zum Kunden (Abfahrt gemeldet, Ankunft mit 152 m gemeldet, nächstes Ziel Firma) und zurück.
- `--gpstest` **mit echtem Kern** (isolierter Datenordner, Transporter gekauft, Auftrag „Hardwareaustausch bei
  Bäckerei Schmitz“ angenommen): **13/13** – zusätzlich „mit dem Spielkern verbunden“, „Kern: Fahrzeug und Spieler
  beim Kunden“, „Kern: Arbeitszeit beim Kunden gestartet“.
- `--worldtest` 25/25 und `--traffictest` 9/9 weiter grün (Godot 4.7.2 am zweiten PC).

**Bekannte Punkte / Grenzen**
- Beim Kunden endet Phase 7 mit der Ankunft (Arbeitszeit läuft). Parken, Aussteigen, Klingeln und Kundendialog folgen
  in Phase 8; bis dahin wird die Arbeit beim Kunden weiter über die Oberfläche gestartet.
- Die Route führt über die Straßenmitte des Graphen (auf die rechte Spur versetzt); Einbahnstraßen und
  Abbiegeverbote gibt es nicht.
- Fahrten zu Fuß werden nicht als Ankunft gewertet (nur mit Fahrzeug).

**So probierst du es aus**
1. `npm run core`, `npm run godot`; in der Oberfläche (Client-Modus) einen Außendienstauftrag annehmen.
2. In Godot in einen Firmenwagen steigen – Minikarte unten rechts, Route auf der Straße, Entfernung in der Anzeige;
   N = nächstes Ziel, M = Stadtplan.
3. Zum Kunden fahren und auf seinem Grundstück anhalten → „Angekommen“, Fahrtkosten gebucht, Arbeitszeit läuft.
4. Prüfung: `node scripts/godot.mjs --headless -- --gpstest` (ohne Kern) bzw. mit `--core-port=… --core-token=…`.

## Phase 8 – Kundenbesuche

**Erledigt**
- **Ablauf wie gefordert:** Fahrzeug auf dem Kundengrundstück parken (Ankunft aus Phase 7) → aussteigen → zum
  Hauseingang gehen → **klingeln** (E an der Klingel, „♪ Ding-Dong ♪“) → nach 1,5–3 s (je Kunde verschieden)
  **öffnet der Kunde die Tür** und tritt heraus (winkt) → **Kundendialog** → **Auftrag starten**. Entfernt man sich
  (> 9 m), geht der Kunde hinein und die Tür schließt sich; erneut klingeln ist jederzeit möglich.
- **Haustür je Kunde** (`godot/scripts/world/customer_site.gd`, eine Instanz pro Kundengrundstück am Eingang der
  Weltdaten): Türrahmen, Türblatt (öffnet nach außen), Stufe und Fußmatte, Klingel mit Namensschild, Leuchte. Türstil
  nach Gebäudetyp: Büro/Firmensitz Glastür, Laden Ladentür mit Schaufenster, Lager Stahltür neben einem Rolltor.
- **Unterschiedliche Kunden:** Kundenfigur aus Grundkörpern mit Aussehen fest aus der Kunden-ID (Kleidung,
  Hautton, Haarfarbe/-länge, Größe, teils Brille) – 8 Kunden, 5 verschiedene Figuren, 4 Gebäude-/Türtypen. Die
  Begrüßung hängt von der Kundenzufriedenheit ab (verärgert / neutral / herzlich) und wechselt täglich; ohne Auftrag:
  „Wir haben heute eigentlich keinen Termin mit Ihnen“; ohne Firmenwagen fragt der Kunde nach dem Werkzeug.
- **Kundendialog** (`visit_dialog.gd`): Ansprechpartner mit Funktion, Firma, Begrüßung, je Auftrag das Anliegen in
  Kundenworten, Station (z. B. „Netzwerkdrucker“), geschätzte Zeit vor Ort und **fehlendes Werkzeug/Material im
  Fahrzeug** (rot); Knopf „Auftrag … besprechen und starten“, „Verabschieden (Esc)“. Die Figur steht während des
  Gesprächs still (`Player.frozen`), die Maus ist frei.
- **Kern** (`src/systems/field/fieldservice.ts`):
  - `doorbell(kunde)` – reine Abfrage: Gesprächsdaten (`VisitInfo`) inkl. Aufträgen (`VisitJob`), Ankunft und
    fehlendem Werkzeug/Material. Ändert nichts (wird von der Oberfläche nicht weitergeleitet).
  - `beginVisit(auftrag)` – startet den Auftrag vor Ort: prüft Ankunft mit Fahrzeug und Werkzeug (über `startWork`,
    lädt bei Netzwerk-/Serverarbeiten das Kundenprojekt), setzt `onsite.startedAt` und den Protokolleintrag
    „Geklingelt, von … empfangen – Auftrag besprochen“. Ein zweiter Aufruf ist harmlos.
  - Neues Feld `OnsiteJob.startedAt` (optional – ältere Spielstände unverändert gültig).
- **Weiterarbeit in der Oberfläche** (Hybrid-Spiel): Die Auftragsansicht zeigt nach dem Start beim Kunden passende
  Knöpfe – „Netzwerk-Labor öffnen“, „Server-Manager öffnen“, „Gerätediagnose vor Ort“ bzw. „Abschlussbericht
  bestätigen lassen“ (neues Ereignis `ui:open-onsite`, nutzt die bestehenden Dialoge aus `src/world/rooms/sites.ts`).
  Status in der Auftragsansicht: „beim Kunden angekommen – klingeln“ / „vor Ort in Arbeit (beim Kunden gestartet)“.
- `world_main.gd`: `core_call()` als gemeinsame Hülle für Kernaufrufe der Besuche (ohne Kern für Tests über
  `fake_core`), neuer Startparameter `--visittest`.

**Getestet**
- `npm test`: **83/83** – neu in `tests/fieldservice.test.ts`: Klingeln ohne Ankunft (Kunde vermisst den Firmenwagen,
  Start abgelehnt), Ankunft ohne Werkzeug (fehlendes Werkzeug genannt, Start abgelehnt), mit Werkzeug Start mit
  Startzeit und Protokoll, zweiter Start ohne doppelten Eintrag, Kunde ohne Auftrag, unbekannter Kunde, Begrüßung je
  Zufriedenheit. Typprüfung (beide Konfigurationen) und Build fehlerfrei.
- `--visittest` ohne Kern: **13/13** – geparkt und ausgestiegen, zur Tür gegangen (um das Fahrzeug herum), Klingel
  anvisiert, Ding-Dong, Kunde öffnet und tritt heraus, Dialog mit Ansprechpartner und Anliegen, Figur steht still,
  Auftrag gestartet, verabschiedet, Tür schließt nach dem Weggehen, Kunde ohne Auftrag, Vielfalt der Kunden/Gebäude.
- `--visittest` **mit echtem Kern** (isolierter Datenordner, Transporter mit geladenem Werkzeug, Auftrag „Hardwareaustausch
  bei Bäckerei Schmitz“): **17/17** – zusätzlich Ankunft im Kern durch die Navigation, „Kern: Auftrag gestartet und im
  Arbeitsprotokoll“, „erneuter Start ist harmlos“.
- Unverändert grün: `--worldtest` 25/25, `--traffictest` 9/9, `--gpstest` 10/10.

**Bekannte Punkte / Grenzen**
- Die Arbeit selbst (Netzwerk-Labor, Server-Manager, Gerätediagnose) und der Abschlussbericht laufen noch in der
  Oberfläche; die Gerätereparatur im Transporter folgt in Phase 9.
- Der Kunde bleibt an der Haustür; begehbare Kundengebäude gibt es nicht (die Gebäude sind geschlossene Körper).
- Klingel und Tür sind nur optisch (kein Ton – das Projekt hat keine Audiodateien in Godot); der Türzustand wird nicht
  gespeichert.
- Die Knöpfe in der Auftragsansicht der Oberfläche sind durch Typprüfung/Tests abgedeckt, im Browser nicht
  angeklickt.

**So probierst du es aus**
1. `npm run core`, `npm run godot`; in der Oberfläche einen Außendienstauftrag annehmen und Werkzeug ins Fahrzeug laden.
2. In Godot zum Kunden fahren (GPS), auf dem Grundstück anhalten, aussteigen, zur Haustür gehen, E an der Klingel.
3. Im Dialog „Auftrag … besprechen und starten“ – danach in der Oberfläche (Aufträge) weiterarbeiten.
4. Prüfung: `node scripts/godot.mjs --headless -- --visittest` (ohne Kern) bzw. mit `--core-port=… --core-token=…`.

## Phase 9 – Mobile IT-Werkstatt im Transporter

**Erledigt**
- **Ablauf (Beispiel aus der Anforderung):** Beim Kunden klingeln, Auftrag besprechen → **Gerät entgegennehmen**
  (Knopf im Kundendialog, das Gerät ist dann in der Hand) → zur **Hecktür** des Transporters → **Laderaum betreten** →
  Gerät **auf die Arbeitsbank legen** → Reparaturfenster: **Prüfschritte**, **Diagnose**, **Reparatur** mit dem
  passenden **Ersatzteil aus dem Fahrzeuginventar** → Gerät von der Bank nehmen → Laderaum verlassen → an der Haustür
  **Gerät zurückgeben** → **Abschlussbericht** (Ursache wählen) vom Kunden bestätigen lassen → Rechnung gebucht.
- **Begehbarer Laderaum** (`godot/scripts/world/van_workshop.gd`): Riffelblechboden, verkleidete Wände, Zurrschienen,
  LED-Deckenleisten und Licht, geöffnete Hecktüren mit Blick nach draußen, Ladekante. Einrichtung:
  - **Arbeitsbank** (links) mit ESD-Matte, Schraubstock, Lötstation, Lupenleuchte und Bedienpunkt,
  - **3 Schubladen** unter der Bank (mit E auf/zu, Inhalt: Schrauben & Kleinteile, Kabel & Adapter,
    Wärmeleitpaste & Reinigung),
  - **Werkzeugwand** über der Bank – zeigt das geladene Werkzeug (Werkzeugkoffer, Kabeltester, Konsolenkabel,
    Service-Notebook auf der **Laptop-Ablage**),
  - **Regale** (rechts) mit Fächern für die **Ersatzteile im Fahrzeug** (Name und Anzahl, aus dem Kern),
  - **Kabeltrommeln**, **PC-Komponenten** in Kartons; beim IT-Service-Transporter zusätzlich Monitor, Messgerät und
    Mini-Rack („Werkstattausbau“).
  - Ein Laderaum für alle Werkstattfahrzeuge (Transporter, IT-Service-Transporter), eigener abgeschlossener Raum
    außerhalb der Stadt; die Hecktür (`van_door.gd`) versetzt hinein, die Hecktür innen wieder hinter das Fahrzeug
    (wie der Keller der Web-Version). Ein mitfahrender begehbarer Innenraum wäre mit der Fahrzeugphysik nicht
    stabil – betreten geht nur bei stehendem Fahrzeug. Der Servicewagen hat keinen Laderaum.
- **Kundengerät zum Tragen** (`device_item.gd`): Notebook, Desktop-PC oder Drucker mit eigenem Modell; Arbeitsbank,
  Klingel und Hecktür lassen sich auch mit dem Gerät in der Hand bedienen (`accepts_drop`).
- **Reparaturfenster** (`workbench_panel.gd`): Fehlerbild, Prüfschritte mit Dauer und Ergebnis, Ursachen mit
  benötigtem Ersatzteil und Bestand im Fahrzeug („fehlt im Fahrzeug“), Diagnose festlegen, Reparatur durchführen,
  Fehlversuche, Gerät von der Bank nehmen.
- **Kundendialog** erweitert: „Gerät entgegennehmen“, Hinweis wo das Gerät ist, „Repariertes Gerät zurückgeben“,
  Ursachenauswahl und „Bericht vom Kunden bestätigen lassen und abrechnen“ – damit lässt sich ein Geräteauftrag
  komplett in Godot erledigen.
- **Kern** (`src/systems/field/fieldservice.ts`): neues Feld `OnsiteJob.deviceAt` (`kunde` → `spieler` →
  `fahrzeug` → `zurueck`) und `deviceVehicle`; Funktionen `takeOnsiteDevice`, `storeDeviceInVehicle`,
  `takeDeviceFromVehicle`, `returnOnsiteDevice`, Abfragen `benchInfo` und `vehicleCargo`, `hasWorkshop`.
  Prüfschritte/Diagnose/Reparatur verlangen im Werkstattablauf das Gerät auf der Arbeitsbank, das Ersatzteil kommt
  aus dem Fahrzeug, in dem das Gerät liegt; der Bericht erst nach der Rückgabe. **Ohne `deviceAt` (Web-Version)
  bleibt der bisherige Ablauf unverändert.** `doorbell()` liefert Gerät und Ursachen mit.
- Gerätestand beim Laden/Neuverbinden (`_sync_devices`): getragenes Gerät wieder in der Hand, Geräte auf
  Arbeitsbänken. Gespeichert im Laderaum → Start am Firmeneingang.
- Behoben (beim Test mit Kern gefunden): Der Kern schickt die Zustandsänderung vor dem Ergebnis – das Gerät wurde
  dadurch doppelt erzeugt bzw. die Bank vorzeitig geleert. Erzeugen ist jetzt einmalig je Auftrag.

**Getestet**
- `npm test`: **99/99** – neu in `tests/fieldservice.test.ts`: kompletter Werkstattablauf (Übergabe erst nach dem
  Gespräch, keine doppelte Übergabe, Prüfen erst auf der Bank, Ablage nur in einem Werkstattfahrzeug beim Kunden, Teil
  aus dem Fahrzeug verbraucht, Bericht erst nach Rückgabe, abgerechnet) sowie Servicewagen ohne Arbeitsbank und der
  unveränderte Web-Ablauf. Typprüfung (beide Konfigurationen) und Build fehlerfrei.
- `--workshoptest` ohne Kern (Ersatzsimulation): **22/22**; **mit echtem Kern** (Transporter, Auftrag
  „Hardwareaustausch“, Desktop-PC mit defektem RAM, Ersatzteile geladen): **25/25** – u. a. 7 Regalfächer,
  5 Prüfschritte/6 Ursachen, RAM aus dem Fahrzeug verbraucht (1 → 0), Rechnung 235 €, Kern: Auftrag gelöst, Gerät
  zurück.
- Unverändert grün: `--worldtest` 25/25, `--traffictest` 9/9, `--gpstest` 10/10 (mit Kern 13/13),
  `--visittest` 13/13 (mit Kern 17/17).

**Bekannte Punkte / Grenzen**
- Laderaum und Reparaturfenster sind durch die automatischen Prüfungen abgedeckt, aber nur ohne Fenster (headless)
  gelaufen – die Optik des Innenraums ist nicht per Bildschirmfoto geprüft.
- Ein abgelegtes Gerät (Q/E auf freier Fläche) bleibt dort liegen; laut Kern trägt man es weiterhin und hat es nach
  dem Neuladen wieder in der Hand.
- Ersatzteile werden weiterhin am Firmenparkplatz über die Oberfläche geladen (Phase 13B); Kartons in Godot sind noch
  nicht ans Lager gekoppelt.

**So probierst du es aus**
1. `npm run core`, `npm run godot`; in der Oberfläche einen Transporter kaufen, einen Außendienstauftrag mit Gerät
   (z. B. „Hardwareaustausch“) annehmen und Werkzeug sowie mögliche Ersatzteile (RAM, SSD, Netzteil) laden.
2. Zum Kunden fahren, klingeln, Auftrag starten, „Gerät entgegennehmen“.
3. Zur Hecktür, E „Laderaum betreten“, an der Arbeitsbank E – prüfen, Diagnose, Reparatur.
4. Gerät von der Bank nehmen, Hecktür, klingeln, „Repariertes Gerät zurückgeben“, Ursache wählen, abrechnen.
5. Prüfung: `npm run godot:workshoptest` (ohne Kern) bzw. mit `--core-port=… --core-token=…`.

## Phase 10 – Grafik und Atmosphäre

**Erledigt**
- **Grafikeinstellungen** (`graphics_settings.gd`, Menü `graphics_menu.gd`, Taste **F10**): Voreinstellungen
  **Niedrig / Mittel / Hoch / Ultra** und Einzeloptionen Schatten, Texturen, Sichtweite, Beleuchtung, Effekte,
  Renderauflösung (50–100 %, darunter FSR-Hochskalierung) und Verkehr. Wirken sofort, gespeichert je PC in
  `user://grafik.cfg` (nicht im Spielstand). `--gfx=low|medium|high|ultra` überschreibt sie (Tests/Messung).
- **Atmosphäre und Tageszeit** (`atmosphere.gd`): Tageszeit aus der Spieluhr des Kerns (ohne Kern eigene Uhr,
  `--time=HH:MM` hält sie fest). Sonnenbogen 6:00–20:30 mit Farbe der Dämmerung, Mondlicht bei Nacht, Himmel,
  Umgebungslicht, Dunst mit Luftperspektive, AgX-Tonemapping. Nachts leuchten Straßenlaternen und rund die Hälfte der
  Fenster (je Fenster eigenes Licht, Emissionskarte), ein Pool echter Lichter (0/6/10/14 je Stufe) wandert zu den
  nächsten Laternen; Firmenwagen und Verkehr schalten Scheinwerfer/Rücklichter ein, das gefahrene Fahrzeug hat echte
  Lichtkegel. Uhrzeit und Grafikstufe im HUD.
- **Effekte je Stufe:** weiche Schatten (2/4 Kaskaden, 60–240 m, Schattenkarte bis 8192), SSAO ab Mittel, SSIL und
  Bildschirmreflexionen ab Hoch, Glühen, Volumennebel und 4× MSAA in Ultra, FXAA in den unteren Stufen,
  anisotrope Filterung.
- **Materialien** (`world_kit.gd`): Oberflächenstruktur mit Normal- und Rauheitskarten (Putz, Asphalt, Pflaster,
  Böden, Hecken, Dachziegel …), Glas mit Reflexion. **Fassaden** mit 4 × 4 verschiedenen Fenstern je Kachel
  (Vorhänge/Jalousien, Fensterbänke, glattes Glas), nachts teilweise beleuchtet.
- **Gebäude** (`world_builder.gd`): Sockel, Dachüberstand mit Schornstein bzw. Attika, Lüftungsgeräte und
  Treppenhausaufbauten auf Flachdächern.
- **Innenräume** (`interior.gd`, 87 Möbel/Geräte): Empfangstheke mit Arbeitsplatz, Sitzgruppe, Pflanzen, Infotafel;
  Großraumbüro mit 8 Arbeitsplätzen (Monitore, Stühle), Regale; Werkstatt mit Werkbänken; Netzwerk-Labor mit Rack;
  Serverraum mit 7 Racks (Status-LEDs), Klimagerät, USV; Anbauräume (Besprechung, Schulung, Lager, Büro …).
  Laufwege der Tests bleiben frei.
- **Fahrzeuge:** Firmenwagen (`vehicle.gd`) mit Radkästen, sichtbaren Rädern mit Felgen, Motorhaube, schräger
  Frontscheibe, Seitenfenstern, Türfugen, Griffen, Spiegeln, Kühlergrill, Stoßfängern, Dachträger (Transporter),
  Metallic-Lack. KI-Verkehr (`traffic.gd`) mit Unter-/Oberbau, Fensterband, Rädern und Lichtern – weiterhin je Teil eine
  MultiMesh (wenige Draw Calls).
- **Leistung:** **Occlusion Culling** (je Stadtgebäude ein Verdecker, 124 insgesamt; Kreuzung 269 → 183 Draw Calls),
  **Sichtweite/LOD**: Bäume, Laternen und Schilder werden je Stufe ab 220–1275 m ausgeblendet (Visibility Range),
  Kameraweite und Dunst passen sich an.

**Getestet**
- Neu `--gfxtest` (`npm run godot:gfxtest`): **22/22** – alle Voreinstellungen (Schatten, SSAO, SSR, Sichtweite,
  Auflösung, Occlusion Culling, Ultra-Effekte, Niedrig ohne Normalkarten/mit FSR), Einzeloptionen und ungültige Werte,
  Speichern/Laden der Einstellungen, Grafikmenü, Tag 13:00 / Nacht 23:00 (Mond, Laternen, Lichterpool, Scheinwerfer,
  Lichtkegel beim Fahren) / Morgendämmerung 6:30.
- Unverändert grün (mit Möbeln und neuen Modellen): `--worldtest` 28/28, `--traffictest` 10/10, `--gpstest` 11/11,
  `--visittest` 14/14, `--workshoptest` 23/23; `npm test` 99/99, Typprüfung und Build fehlerfrei.
- **Leistungsmessung** (RTX 5060, 1280×720 Fenster, VSync 144 Hz) – alle Blickpunkte in allen Stufen am VSync-Limit
  (143,9–144,1 FPS, schlechtester Einzelframe ≤ 9,3 ms):

  | Blickpunkt | Draw Calls vorher | Mittel Tag | Mittel Nacht | Niedrig | Ultra |
  |---|---|---|---|---|---|
  | Empfang | 114 | 169 | 159 | 139 | 220 |
  | Flur | 373 | 526 | 530 | 459 | 937 |
  | Eingang | 163 | 255 | 247 | 245 | 336 |
  | Parkplatz | 172 | 293 | 351 | 233 | 815 |
  | Straße | 223 | 249 | 250 | 216 | 402 |
  | Kreuzung | 269 | 183 | 183 | 169 | 419 |
  | Überblick | 252 | 321 | 321 | 211 | 374 |

  Grafikspeicher: vorher 234 MB, jetzt Niedrig 194 / Mittel 236 / Ultra 442 MB. Aufbau der Welt 62 → ~150 ms
  (Möbel, Fassadentexturen).
- Bildschirmfotos: `docs/screenshots/godot-phase10/vorher/` und `nachher/{tag,nacht,niedrig,ultra}/`.
- Behoben beim Prüfen der Nachtbilder: Ganze Fassaden leuchteten statt der Fenster (Godots Emissions-Operator
  „Addieren“ addierte die Emissionsfarbe zur Fensterkarte) – jetzt „Multiplizieren“, dazu sanfteres Glühen.

**Bekannte Punkte / Grenzen**
- **Wetter** (Regen, Nässe, Wolken) ist nicht umgesetzt – laut Anforderung spätere Erweiterung; die Atmosphäre ist
  darauf vorbereitet (Himmel/Dunst zentral in `atmosphere.gd`).
- Verkehrsdichte nach Tageszeit fehlt noch (Anzahl je Grafikstufe, wirkt beim nächsten Start).
- Die Messung ist durch VSync begrenzt; echte Reserven auf schwächerer Hardware sind nicht gemessen. Mehr Draw Calls
  durch Möbel/Details – bei Bedarf Möbel je Raum zu einem Mesh zusammenfassen.
- Modelle bleiben aus Grundformen gebaut (keine externen 3D-Modelle/Texturen, damit keine Lizenzfragen).

**So probierst du es aus**
1. `npm run godot`, in der Welt **F10** – Voreinstellung wählen oder einzelne Optionen ändern.
2. Nacht ansehen: `node scripts/godot.mjs -- --time=22:30` (oder warten, bis die Spieluhr des Kerns Abend zeigt).
3. Prüfung: `npm run godot:gfxtest`; Messung: `npm run godot:bench`.

## Phase 11 – Windows-Release, Launcher, Auto-Update

**Erledigt**
- **Eine EXE für Spieler** – `IT-Company-Simulator.exe`, ohne installiertes Node, Godot oder Vite. Aufbau des
  Release-Ordners:

  | Datei | Inhalt |
  |---|---|
  | `IT-Company-Simulator.exe` (+ `_console.exe`) | Godot-Laufzeit (Release-Vorlage), lädt automatisch … |
  | `IT-Company-Simulator.pck` | … den **Launcher** (`desktop/launcher/`, eigenes kleines Godot-Projekt) |
  | `update.json` | Update-Quelle (`{"feed": "https://…/latest.json"}`) |
  | `app/version.json` | installierte Version |
  | `app/node/node.exe`, `app/core/` | Spielkern (gebündelt, ohne `node_modules`) |
  | `app/ui/` | Oberfläche (Vite-Build), **vom Kern ausgeliefert** |
  | `app/welt/welt.exe`, `welt.pck` | 3D-Welt (Godot-Laufzeit + Spielpaket) |

- **Ablauf beim Start:** Startfenster → beim ersten Start Frage „Installieren“ (nach `%LOCALAPPDATA%\Programs`,
  Verknüpfungen in Startmenü und auf dem Desktop) oder „Ohne Installation spielen“ → verwaisten Kern eines Absturzes
  sauber beenden (speichert) → **Updateprüfung** → Spielkern unsichtbar starten (freier Port, zufälliges Token) →
  Oberfläche im **Edge-App-Fenster** (InPrivate, eigenes Profil – keine Anmelde-/Sync-/Cookie-Dialoge) → 3D-Welt. Der
  Launcher beendet sich; **beim Schließen der Welt** speichert der Kern, beendet sich, und das Oberflächenfenster
  schließt.
- **Gemeinsame Spielstände:** wie in der Entwicklung `%APPDATA%\ITCompanySimulator\saves` (Kern), Protokolle in
  `…\logs` (`kern.log`, `launcher.log`; Token wird nie protokolliert). Updates und Deinstallation lassen sie unberührt.
- **Auto-Update:** `latest.json` (`version`, `url` – relativ erlaubt, `sha256`, `size`). Nur https (bzw. 127.0.0.1 für
  Tests); Paket wird per **SHA-256** geprüft, nach `app.neu` entpackt (Pfade ohne `..`) und erst dann gegen `app`
  getauscht; ein neuer Launcher (`.pck`) wird nach dem Beenden eingesetzt. Fehler (offline, Prüfsumme) halten das
  Spiel nie auf – es startet mit der installierten Version. Ein ZIP dient zugleich als Erstinstallation und
  Update-Paket.
- **Kern** (`core/server.ts`): liefert mit `ITCS_UI_DIR` die Oberfläche aus (nur Dateien im Ordner, sonst 404),
  `POST /shutdown` (nur mit Token) speichert und beendet; `core/logfile.ts` schreibt mit `ITCS_LOG_FILE` in eine Datei
  (nicht in die Konsole – Node schreibt unter Windows synchron in Pipes, eine ungelesene Pipe hielt den Kern an).
  Core-Build bündelt jetzt alles (`ssr.noExternal`).
- **Behoben (beim Test gefunden):** Der Kern bemerkte das Beenden der Welt nicht (halb offene Verbindung des
  HTTP-Servers, `core/ws.ts` reagiert jetzt auf `end`) – vorher blieb der Client angemeldet und hätte z. B. die
  Spieluhr weiterlaufen lassen.
- **Welt** (`core_client.gd`): im Release (`--itcs-release`) Fenstertitel, beim Schließen Kern beenden und das
  Oberflächenfenster schließen.
- **Build:** `npm run release:win [-- --feed=URL --out=ORDNER]` – Typprüfung, Kern, Oberfläche, Godot-Pakete (Welt und
  Launcher, `--export-pack`), Laufzeiten, `version.json`, `LIESMICH.txt`, `LIZENZEN.txt` (Godot, Node: MIT),
  Signaturprüfung, ZIP (über `tar.exe` aus Windows) und `latest.json`. Keine neuen npm-Abhängigkeiten, keine Downloads.
- **Das bestehende Release (Browser-Version, `npm run build`) ist unverändert.**

**Getestet**
- `npm run release:test`: **14/14** – Launcher-Selbsttest **13/13** (Kern startet, liefert Oberfläche und Skripte aus,
  sperrt Pfade außerhalb, Beenden nur mit Token, `--worldtest` aus dem Spielpaket gegen den Kern, Welt an-/abgemeldet,
  sauber gespeichert, Token nicht im Protokoll); Update 0.9.0 → 1.8.0 (alte Dateien weg, keine Zwischenordner),
  „aktuell“ beim zweiten Start, manipuliertes Paket verworfen, Quelle offline → Start trotzdem, unverschlüsselte
  fremde Quelle abgelehnt; Installation in einen Testordner; Programme signiert (Node) bzw. unveränderte offizielle
  Godot-Vorlagen.
- Von Hand mit Fenstern (eigener Datenordner): Start → Kern, Oberfläche (im Kern angemeldet) und Welt laufen, der
  Launcher beendet sich; Welt schließen → gespeichert, Kern, Welt und Oberfläche beendet. Absturz (Welt hart beendet)
  → nächster Start beendet den verwaisten Kern sauber, nur ein Kern läuft.
- Unverändert grün: `npm test` 99/99, alle Godot-Tests (gfx 22, world 28, traffic 10, gps 11, visit 14, workshop 23;
  mit Kern gps/visit/workshop OK), Typprüfung.

**Bekannte Punkte / Grenzen**
- **Godot-Exportvorlagen 4.7.2** sind installiert (offizieller Download, SHA-512 gegen Godots `SHA512-SUMS.txt`
  geprüft): Laufzeit ist die Release-Vorlage (104 MB statt 173 MB, kein „(DEBUG)“ im Titel), **ZIP 107 MB** (vorher
  199 MB). Die Vorlagen sind – anders als die Godot-Programmdatei – **nicht signiert**; Smart App Control lässt sie hier
  über ihre Reputation zu (geprüft: Selbsttest, Fensterstart). Der Release-Test akzeptiert sie nur, wenn sie
  byte-gleich mit der offiziellen Vorlage sind. Sollte ein PC sie blockieren: `release:win -- --runtime=editor`
  (signierte Godot-Programmdatei, größer). Release-Vorlagen erlauben kein `--main-pack` – die Welt lädt `welt.pck`
  deshalb über den gleichen Namen wie `welt.exe`.
- **Node-Laufzeit:** mitgeliefert wird das Node, mit dem gebaut wird (hier eine signierte Node-24-Fassung aus einer
  anderen Anwendung). Für veröffentlichte Releases besser mit dem offiziellen Node von nodejs.org bauen (ebenfalls
  signiert).
- **Kein Installer-Programm:** Eine eigene Setup-EXE wäre unsigniert und würde von Smart App Control blockiert;
  installiert wird daher aus dem entpackten ZIP heraus. Mit einem Code-Signing-Zertifikat könnten später ein
  klassischer Installer und eigene EXE-Dateien folgen.
- **Update-Quelle** ist noch nicht festgelegt (kein Git-Remote) – beim Bauen mit `--feed=` angeben; ohne Quelle gibt
  es keine Updateprüfung.
- Ohne Edge öffnet sich die Oberfläche im Standardbrowser (wird beim Beenden nicht geschlossen). Einstellungen der
  Oberfläche im Browser-Speicher gelten nur für die Sitzung (InPrivate); Spielstände liegen ohnehin im Kern.
- Der Launcher selbst (`.exe` = Godot-Laufzeit) wird nicht automatisch aktualisiert, nur sein Spielpaket und `app/`.

**So probierst du es aus**
1. `npm run release:win` (ohne npm: `node scripts/release-windows.mjs`) → `release/1.8.0/IT-Company-Simulator/`.
2. `IT-Company-Simulator.exe` starten → „Ohne Installation spielen“ → Welt und Oberfläche öffnen sich.
3. Welt schließen → alles beendet, Spielstand gespeichert. Prüfen: `npm run release:test`.
4. Updates: mit `--feed=https://…/latest.json` bauen, ZIP und `latest.json` dort ablegen; bei der nächsten Version
   (Version in `package.json` erhöhen) holen sich installierte Spiele das Update beim Start.

> **Nachtrag 20.11.2026 – Außenwelt A1–A7:** Die Außenwelt läuft inzwischen im Hauptspiel (Three.js); die EXE startet
> nur noch **ein** Spielfenster, die Godot-Welt wird nicht mehr ausgeliefert. Details: [INTEGRATION_AUSSENWELT.md](INTEGRATION_AUSSENWELT.md).

## Migration abgeschlossen

Alle 11 Phasen sind umgesetzt. Offene Erweiterungen: Wetter, Verkehrsdichte nach Tageszeit, Code-Signing-Zertifikat
(klassischer Installer), feste Update-Quelle.

---

## Erweiterung N1 – Nachtsystem: illegaler Geschäftszweig und dynamische Gebäudesicherheit

_Stand: 21.11.2026 · Zweig `godot-migration` · rein fiktive Spielmechanik_

### Technische Planung (Bestandsaufnahme vor der Umsetzung)

**Wichtigster Befund:** Seit der Integration A1–A7 ([INTEGRATION_AUSSENWELT.md](INTEGRATION_AUSSENWELT.md)) läuft die
ausgelieferte Spielwelt vollständig im Three.js-Hauptspiel; Godot ist nur noch Entwicklungsreferenz und wird nicht mehr
ausgeliefert. Die Spielregeln liegen nach der Architektur (Abschnitt 2.1 in ARCHITEKTUR_GODOT.md) **im Spielkern**
(TypeScript, `src/systems`), den Kern, Web-Version und jeder Client (auch Godot über `core_client.gd`) gemeinsam nutzen.
Die geforderten „separaten Systeme“ sind deshalb als **eigenständige Kernmodule mit genau diesen Namen** umgesetzt
(nicht in GDScript – das wäre doppelte Logik und liefe im ausgelieferten Spiel nicht). Ihr Zustand liegt im gemeinsamen
Spielstand (`night`) und wird über die bestehende Synchronisation an alle Clients verteilt.

| Gefordert | Umsetzung | Erweitertes bestehendes System |
|---|---|---|
| TimeSystem | `src/systems/night/time.ts` – Tagesabschnitte, Nacht 22–5 Uhr, Öffnungszeiten, „Nachtdatum“ | Spieluhr (`state.time`) bleibt die einzige Uhr |
| BuildingStateSystem | `src/systems/night/buildings.ts` – persistente Gebäude | Kundengrundstücke/Standorte (`SITES`, `CUSTOMER_PLOTS`, Innenräume aus `sites.ts`) |
| SecuritySystem | `src/systems/night/security.ts` – Kameras, Alarm, Einstiege, Zufallsereignisse | – |
| NPCSecuritySystem | `src/systems/night/guards.ts` – Dienstplan und KI der Wachen | Figurenbaukasten (`createCharacter`, Animationen) |
| NightMissionSystem | `src/systems/night/missions.ts` – Nachtaufträge | Wallet/Protokoll des Kellers |
| LootSystem | `src/systems/night/loot.ts` – Beute als erweiterter Kellergegenstand (`UgItem`) | Kellerlager, Werkbank, Verkauf, Razzia |
| WantedSystem | `src/systems/night/wanted.ts` – Fahndung, Strafen, Einschränkungen, Ruf | Ermittlungsdruck/Razzien des Kellers (`risk.ts`) |
| UndergroundBusinessSystem | `src/systems/night/business.ts` – Einlagern, Hehler, Ausschlachten, Ausbau | Keller ab Stufe 10 (Phase 14) |
| Ablaufsteuerung | `src/systems/night/night.ts` – `processNight()` in der Simulationskette, Spieleraktionen | `src/core/simulation.ts` |
| Daten | `src/data/night.ts` (Beutekatalog, Grundrisse mit Plätzen/Kameras/Rundgängen, Gebäudeprofile, Balance-Werte), `src/types/night.ts` | – |
| Spielwelt | `src/world/rooms/nightOps.ts` – Gebäudefronten, Innenraum bei Nacht, Wache, Kameras, HUD | `World.ts`, `plots.ts`, `PlayerController` |
| Oberfläche | `src/ui/underground/nightView.ts` – Bereich „Nacht & Beute“ im Schattenmarkt | `UndergroundUI.ts` |

Speichern: neuer Teilbereich `night` in `PersistedState` (Store: `updateNight`, `snapshot`, `hydrate` mit Standardwerten
für ältere Spielstände), Schema `shared/schemas/save.schema.json`. Kern-Schnittstelle: alle Exporte unter
`src/systems/night` werden automatisch freigegeben, `processNight` ist (wie alle `process…`) gesperrt und läuft nur im
Kern-Takt. Zufall über `Math.random` (im Client-Modus aufgezeichnet und im Kern nachgespielt) bzw. reproduzierbare
Zufallsquellen je Gebäude und Zeitpunkt – Kern und Web-Version kommen zum selben Ergebnis.

### Erledigt – Mechaniken

**1 · Tag und Nacht.** Tagsüber bleiben alle legalen Abläufe unverändert (Aufträge, Kundenbesuche, Reparaturen).
Neu: Gebäude lassen sich tagsüber **erkunden** (Stelle an der Fassade neben der Eingangstür → Fenster, Tür, Ausstattung
werden mit Zeitpunkt notiert). Nachts (22–5 Uhr) öffnet auf Klingeln niemand; die Innenräume der Kunden sind dunkel
(Notlicht, Kellerstimmung der Welt), der Ansprechpartner ist nicht da. An derselben Fassadenstelle wird nachts der
Einbruch geplant.

**2 · Persistente Gebäude.** Für alle 8 Kundengebäude gespeichert: Typ und Grundriss (Vorlage Büro/Laden/Lager/
Firmensitz), Sicherheitsstufe 1–5 (Grundwert + befristete Erhöhung), IT-Ausstattung (Geräte an festen Plätzen),
Fenster- und Türzustände, Alarmstatus und Code, Sicherheitsdienst, Beutewert, erledigte Aufträge, Spielerwissen
(Ausstattung, Grundriss, Kameras, Wache, Alarmcode, letzte Beobachtung, Notizen), Einbrüche, Ersatzbeschaffung.

**3 · Tagesaufträge mit Folgen.** Jeder **gelöste offizielle Auftrag** in einem Kundengebäude wird einmal ausgewertet:
Vor-Ort-Aufträge zeigen Ausstattung, Grundriss und Kameras, mit 35 % den Alarmcode („Zettel am Monitor“) und mit 50 %
den Wachplan; Werkstatt-/Fernwartungsaufträge die Ausstattung (Meldung „Für später notiert“). Fenster und Türen ändern
sich **alle 30 Spielminuten**: tagsüber geöffnet/gekippt, in den zwei Stunden nach Geschäftsschluss schließt das
Personal nach und nach (manches bleibt offen – je niedriger die Sicherheit, desto häufiger), Türen werden abgeschlossen
oder verriegelt (manchmal nur zugezogen), die Alarmanlage scharf geschaltet (selten vergessen), um 18:00 wird der
Sicherheitsdienst für die Nacht eingeteilt. Reproduzierbarer, aber nicht vorhersehbarer Zufall je Gebäude und
Zeitpunkt. Nach einem Einbruch: Sicherheit +1/+2 (befristet), mehr Kameras, neuer Alarmcode (altes Wissen wertlos),
Ersatzgeräte nach 4–7 Tagen, ggf. befristeter Wachdienst.

**4 · Sicherheit.** Kameras (schwenkend, Sichtkegel 70°/9 m; Sichtfeld sichtbar, wenn aus einem Auftrag bekannt),
Alarmanlage mit **Eingangsverzögerung** (≈ 40 s zum Bedienteil: Code eingeben oder riskant überbrücken), Tür- und
Fensterkontakte (ab Stufe 3), Aufschaltung der Kameras auf die Leitstelle (ab Stufe 3), Wachen mit Dienstplan
(Einteilung 18:00, Dienst 20–6 Uhr, Pause die ersten 8 Minuten jeder Stunde) und Rundgang je Grundriss. Wachen sehen
(Sichtkegel 100°, Taschenlampe), hören (Rennen, schwere Geräte, Zufallsereignisse), werden misstrauisch, suchen,
verfolgen und stellen den Spieler. Zufallsereignisse während des Einbruchs: Streifenwagen, Bewegungsmelder, Nachbar,
Telefon, stiller Alarm (Polizei früher). **Ducken (C)**: leiser, schwerer zu sehen, langsamer. Konsequenzen: Fahndung,
Polizei-Anfahrt, Festnahme.

**5 · Nachtaufträge.** Täglich neue Angebote (3 + Ausbaustufe), abhängig vom Zustand der Gebäude: bestimmtes Gerät,
Laptops sammeln, PCs/Server abtransportieren (schwer, mehrere Gänge), Smartphones/Tablets sammeln, unentdeckt bleiben
mit Mindestbeute. Schwierigkeit 1–5 aus Sicherheitsstufe, Wache und Ziel; Prämie in NXC, Mindestruf in der Szene,
2 Tage Frist, ein aktiver Auftrag. Gleiche Tage liefern gleiche Angebote, verschiedene Tage verschiedene.

**6 · Beute.** Büro-/Gaming-Laptops, Business-/Gaming-PCs, Smartphones, Tablets, Server, Monitore, PC-Komponenten
(fiktive Marken). Je Gerät: Typ, Zustand, Marktwert, Seltenheit, Gewicht, Inventargröße, Verkaufspreis (Markt, Hehler).
Tasche mit Plätzen und Gewicht (wächst mit dem Ausbau), Last macht langsamer. Beute ist ein erweiterter
Kellergegenstand und kommt nach dem Verlassen ins **Fahrzeug**, auf dem Firmengelände ins **Kellerlager**.

**7 · Keller / illegaler Geschäftszweig.** Bestehend und mitgenutzt: Werkbank (untersuchen, Teile ausbauen, zerlegen,
Mängel beheben, aufarbeiten, zurücksetzen – jetzt auch Tablets), Rechner, Lagerregale, Marktplatz. Neu: Beute
einlagern, **Hehler** (direkter Verkauf gestohlener Geräte, weniger Aufsehen), **Server ausschlachten**
(Speicher/Laufwerke als Einzelteile), **Ausbau** in drei Stufen mit NXC (Hehler-Kontakt, Aufbereitungslinie,
Exportnetz). Neue Gerätearten Tablet/Server/Monitor im Lager.

**8 · Risiko.** Fahndungslevel 0–5 Sterne (HUD), Beweislast, tägliche Polizeikontrollen (Beute im Fahrzeug wird
beschlagnahmt + Strafe + Fahrzeug sichergestellt; bei hoher Fahndung steigt der Ermittlungsdruck auf den Keller),
Festnahme (Strafe vom Firmenkonto, Tasche und Fahrzeugbeute beschlagnahmt, Reputation −12, Kunde verliert Vertrauen,
Strafbefehl-Mail, Observation 5 Tage, Fahrzeug 3 Tage, Ermittlungsdruck +15), **Konten beobachtet** ab 4 Sternen
(keine Auszahlung aus dem Wallet). Ruf in der Szene (Aufträge, Hehlerpreise). Je mehr Einbrüche, Beutewert und Ausbau,
desto stärker steigt die Fahndung, desto schneller kommt die Polizei und desto langsamer sinkt die Fahndung.

**9 · Balance.** Eine Nacht bringt beim Hehler grob 600–2.500 €, mit Auftrag bis ~3.000 € zusätzlich – mehr als ein
einzelner Auftrag. Eine Festnahme kostet aber ≥ 2.500 € Strafe, die Beute, Reputation und Tage ohne Einbrüche. Das
legale Unternehmen bleibt nötig: Zugang erst mit dem Keller (Stufe 10, 60.000 €), die besten Einbrüche erst mit Wissen
aus offiziellen Aufträgen (Alarmcode, Kameras, Grundriss), gute Reputation wirkt als **Tarnung** (bis −30 % Fahndung
und Strafen), Strafen gehen vom Firmenkonto, Auszahlungen aus dem Wallet bleiben durch Gebühren und Ermittlungsdruck
begrenzt.

### Geändert an bestehenden Dateien

`src/state/gameStore.ts` (Bereich `night`, `updateNight`, Speichern/Laden), `src/core/simulation.ts`
(`processNight`), `src/types/domain.ts` (Gerätearten tablet/server/monitor, Protokollarten hehler/nachtauftrag),
`src/systems/underground/model.ts` (Bezeichnungen), `…/underground.ts` (keine Auszahlung bei beobachteten Konten),
`…/bench.ts` (Tablets zurücksetzen), `src/world/World.ts` (Nachtmodul, Dunkelheit in Kundengebäuden nachts),
`src/world/rooms/plots.ts` (nachts öffnet niemand), `src/player/PlayerController.ts` (Augenhöhe beim Ducken,
Geschwindigkeit für Lärm), `src/ui/underground/UndergroundUI.ts` (Bereich „Nacht & Beute“, Hehler/Ausschlachten im
Lager), `src/ui/styles.css` (Einbruchs-HUD), `shared/schemas/save.schema.json`. Keine Funktion entfernt.

### Getestet

- Neu `tests/night.test.ts` – **21 Tests**: Tagesabschnitte; alle Gebäude mit allen Eigenschaften; Zustandswechsel über
  30 Tage (nachts verschlossen, Fenster mal offen, nicht jede Nacht); Wachdienst-Einteilung und Dienstplan; Speichern →
  Laden → identischer Gebäudezustand, alter Spielstand ohne `night`; Wissen aus Vor-Ort-/Fernwartungsauftrag (einmalig);
  Erkundung; Sichtkegel, Kameras, Einstiegswege, Kontakte; Wachen (Patrouille, Erkennung, Ducken, Verfolgung,
  Stellen); Beutewerte, Tasche, Hehlerpreise; Sperren (Tag, ohne Keller, ohne Fahrzeug); Einbruch mit Code → Beute →
  Fahrzeug → Gebäude reagiert → Ersatz; verpasste Eingangsverzögerung → Polizei → Festnahme mit allen Folgen;
  Bedienteil, Kamera, Wache, Stellen; Fahndung/Kontrolle/Tarnung/Risiko; Kontensperre; Nachtaufträge (täglich anders,
  reproduzierbar, Annahme, Erfüllung mit Prämie); Einlagern, Hehler, Ausschlachten, Ausbau; Balance; Grundrisse;
  Kern-Freigabe und identisches Nachspielen eines Einbruchs im Kern.
- `npm test` gesamt: **161/161**; Typprüfung (`tsconfig.json`, `tsconfig.node.json`) und Produktions-Build fehlerfrei.
- Im laufenden Spiel (Dev-Server, Browser): Planungspanel nachts mit Zuständen und Chancen; Einbruch per Tür (Alarm
  piept, Countdown im HUD) und per Code; 13 Geräte, 4 Kameras und Wache im Gesundheitszentrum; Gerät anvisieren →
  „Einpacken“ → HUD (Plätze, kg, Wert); durch die Tür hinaus → Beute im Fahrzeug, Gebäude mit höherer Sicherheit;
  Wache erkennt den Spieler nach ~2 s, verfolgt und stellt ihn → Strafe, Reputation, Mail, Observation, zurück am
  Empfang; Schattenmarkt „Nacht & Beute“ mit Fahndung, Einschränkungen, Aufträgen, Ausbau und Dossiers. Keine
  Konsolenfehler aus dem neuen Code.

### Bekannte Punkte / Grenzen

- **Godot:** Die Systeme sind Kernmodule (siehe Planung). Die Godot-Welt (nicht ausgeliefert) erhält den Zustand
  `night` über die Synchronisation, stellt ihn aber nicht dar; eine Darstellung dort wäre ein eigener Schritt.
- Einbruchsziele sind die 8 Kundengebäude (mit begehbarem Innenraum); die übrigen Stadtgebäude haben keine Innenräume.
- Wachen laufen ihre Route ohne eigene Kollision (Routen liegen in freien Gängen); Möbel verdecken die Sicht nicht.
- Die Deckenpanels der Kunden-Innenräume leuchten nachts weiter (gemeinsames Material mit dem Büro); Raumlicht und
  Umgebungslicht sind gedimmt.
- Polizei-Anfahrt in Spielminuten (75–150; bei 1 Spielminute je Sekunde ≈ 1–2,5 Minuten Echtzeit).
- Nicht von Hand gespielt (Maus/Tastatur): die Prüfungen im Browser liefen über die Testschnittstelle `__game`.

### So probierst du es aus

1. Keller kaufen (ab Stufe 10) – für schnelle Tests `?cheat=max`. Mit einem Firmenwagen nachts (22–5 Uhr, Zeitraffer
   in den Einstellungen) zu einem Kunden fahren.
2. An der Fassade **neben der Eingangstür** „Einbruch planen“ (tagsüber: „Gebäude erkunden“) → Einstiegsweg wählen.
3. Drinnen: Bedienteil neben der Tür (Code/Überbrücken), Geräte mit **E** einpacken, **C** ducken, Kameras und Wache
   meiden, durch die Eingangstür hinaus.
4. Zurück zur Firma fahren → Kellerrechner → **Nacht & Beute** → „In den Keller bringen“; im Lager Hehler/Markt,
   Werkbank zum Aufarbeiten/Zerlegen. Prüfung: `npm test` (Datei `tests/night.test.ts`).

---

## Erweiterung W – Wohnsiedlung, Einbruch, Loot, Inventar & Schnellzugriff

_Stand: 24.11.2026 · Zweig `godot-migration` · rein fiktive Spielmechanik_

Sieben Phasen W1–W7 (Inventar und Schnellzugriff, Darknet-Ausrüstung und Paketstation, Wohnsiedlung außen, Wohnungen
innen, Bewohner-NPC-System, Einbruch und Geräuschsystem, Datenträger-Analyse). Planung, Ergebnisse je Phase,
geänderte Dateien und Prüfungen: [WOHNSIEDLUNG_PLAN.md](WOHNSIEDLUNG_PLAN.md). Neue Spielstandbereiche (mit
Standardwerten für ältere Spielstände): `playerInv`, `gearShop`, `homes`. Tests gesamt 210.
