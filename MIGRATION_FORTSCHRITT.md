# Migration auf Godot 4 – Fortschritt

Architektur und Plan: [ARCHITEKTUR_GODOT.md](ARCHITEKTUR_GODOT.md). Ausgangsversion: 1.8 (reine Vite/Three.js-Webanwendung).

## Status

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Bestandsaufnahme und Architektur | ✅ abgeschlossen (19.11.2026) |
| 2 | Absicherung (Git), Godot-Projekt, Kern-Gerüst, Verbindungs-Prototyp | ✅ abgeschlossen (19.11.2026) |
| 3 | Gemeinsame Spieldaten (Kern, Speichern in Datei, Synchronisation, Spielstand-Übernahme) | ✅ abgeschlossen (19.11.2026) |
| 4 | 3D-Welt in Godot (Firmengelände, Parkplatz, Stadt) | offen |
| 5 | Third-Person-Spieler und Fahrzeuge | offen |
| 6 | KI-Verkehr | offen |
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
  `scenes/main.tscn` + `scripts/main.gd` (Kapital live, Testbuchung, Spieluhr-Schalter, Selbsttest `-- --selftest`).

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
  verwirft veränderte Downloads) und `scripts/start-godot.ps1` (startet Spiel oder Editor, warnt, wenn der Kern
  nicht läuft). npm-Skripte: `godot:setup`, `godot`, `godot:editor`.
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
2. `npm run dev` und den Link öffnen → „Fortsetzen“; `npm run godot` startet die Godot-Szene.
3. In der Oberfläche beim Großhandel eine „NVMe-SSD 500 GB“ kaufen → Godot zeigt den Lagerbestand sofort;
   in Godot „SSD verbauen“ → das Lager in der Oberfläche sinkt sofort.
4. Alten Browser-Spielstand übernehmen: in der Web-Version (ohne `?core`) „Spielstand exportieren“, dann im
   Client-Modus „Spielstand importieren …“ – oder die Datei nach `%APPDATA%\ITCompanySimulator\saves\import\` legen
   und den Kern starten.

## Nächste Schritte (Phase 4 – 3D-Welt in Godot)

1. Firmengebäude nach dem heutigen Grundriss (`src/world/layout.ts`), Außenparkplatz mit Stellplätzen.
2. Straßennetz, Kreuzungen, Gehwege, Wohn- und Geschäftsviertel, Grün, Beleuchtung, Schilder.
3. Begehbar mit Kollision, Leistungsmessung; Kundengrundstücke als `shared/data/world-sites.json`.
