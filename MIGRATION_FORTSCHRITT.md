# Migration auf Godot 4 – Fortschritt

Architektur und Plan: [ARCHITEKTUR_GODOT.md](ARCHITEKTUR_GODOT.md). Ausgangsversion: 1.8 (reine Vite/Three.js-Webanwendung).

## Status

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Bestandsaufnahme und Architektur | ✅ abgeschlossen (19.11.2026) |
| 2 | Absicherung (Git), Godot-Projekt, Kern-Gerüst, Verbindungs-Prototyp | ✅ abgeschlossen (19.11.2026) |
| 3 | Gemeinsame Spieldaten (Kern, Speichern in Datei, Synchronisation, Spielstand-Übernahme) | offen |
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

**Bekannte Punkte**
- `core/` wird nicht von `tsc` geprüft (wie `tests/`): Für Node-Typen fehlt `@types/node`. Vorschlag für Phase 3:
  `@types/node` als Entwicklungsabhängigkeit aufnehmen und `core/` in die Typprüfung einbeziehen.
- Das Projekt liegt weiterhin im OneDrive-Ordner. Der Godot-Importcache (`godot/.godot/`) ist von Git
  ausgeschlossen, wird aber von OneDrive synchronisiert; empfohlen: Ordner aus dem Sync nehmen oder Projekt nach
  z. B. `C:\Projekte\IT Simulator` verschieben.
- Die Frage „Oberfläche im Spiel: zweites Fenster oder Webansicht in Godot“ wird mit Phase 3 (Client-Modus der
  Oberfläche) geprüft.

**So startest du den Prototyp**
1. Kern starten: `npm run core` (bleibt geöffnet; Strg+C speichert und beendet).
2. Godot: `C:\Users\RN\Tools\Godot\Godot_v4.7.2-stable_win64.exe --path godot` (oder Editor öffnen und F5).

## Offene Entscheidungen (vor Phase 3)

1. `@types/node` als Entwicklungsabhängigkeit (nur Typen, keine Laufzeit) für die Typprüfung von `core/`?
2. Projekt aus dem OneDrive-Ordner verschieben?

## Nächste Schritte (Phase 3 – gemeinsame Spieldaten)

1. Freigabeliste zu einem vollständigen Register aller Systemfunktionen ausbauen (`core/api.ts`).
2. Spielstand-Übernahme: Export/Import in der Web-Version, Import im Kern (Version 1 → 2).
3. Client-Modus der Vite-Oberfläche (Spiegel + Weiterleitung „Vorhersage + Korrektur“), Prototyp mit dem
   SSD-Beispiel: Godot verbaut eine SSD → Lager in der Oberfläche aktualisiert sich sofort.
4. JSON-Schemas des Protokolls unter `shared/schemas/`.
