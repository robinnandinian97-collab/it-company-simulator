# Migration auf Godot 4 – Fortschritt

Architektur und Plan: [ARCHITEKTUR_GODOT.md](ARCHITEKTUR_GODOT.md). Ausgangsversion: 1.8 (reine Vite/Three.js-Webanwendung).

## Status

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Bestandsaufnahme und Architektur | ✅ abgeschlossen (19.11.2026) |
| 2 | Absicherung (Git), Godot-Projekt, Kern-Gerüst, Verbindungs-Prototyp | ⏳ wartet auf Freigabe |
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

## Offene Entscheidungen (vor Phase 2)

1. Git-Repository anlegen und das Projekt aus dem OneDrive-Ordner lösen (oder `node_modules`, `dist`, Godot-Cache
   vom Sync ausnehmen)?
2. Godot-Version: aktuelle stabile 4.x, Sprache GDScript (empfohlen).
3. Oberfläche im Spiel: zweites Fenster (Electron) oder Webansicht in Godot – wird im Prototyp geprüft.
4. Neue Abhängigkeiten in Phase 2/3: WebSocket-Bibliothek (`ws`) oder eigene schlanke Umsetzung.

## Nächste Schritte (Phase 2)

1. Absicherung: `git init`, `.gitignore`, erster Commit des Stands 1.8.
2. Godot installieren, Projekt `godot/` mit leerer Startszene und Autoload `CoreClient.gd`.
3. `core/server.ts` mit `/health` und WebSocket; npm-Skript `core`.
4. Prototyp: Godot-Szene zeigt das Firmenkapital live aus dem Kern; Web-Version unverändert prüfen.
