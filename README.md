# IT Company Simulator

Ein 3D-Browserspiel, in dem du dein eigenes IT-Systemhaus aufbaust – und dabei praxisnah
die Inhalte der Ausbildung **Fachinformatiker/in für Systemintegration (FISI)** lernst.

Du bewegst dich in der Ego-Perspektive durch dein Firmengebäude, benutzt Computer,
untersuchst Hardware, prüfst Netzwerkverbindungen im Terminal und betrittst den Serverraum.

> Aktueller Stand: **Version 1.8 – alle 10 Phasen abgeschlossen, Großhandel, Empfang, Geräteannahme, geheimer Keller, Grafik-Upgrade, Unternehmensausbau (Anbau Ost), Außendienst mit Firmenfahrzeugen** (siehe [PROGRESS.md](PROGRESS.md))

## Schnellstart

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
npm install
```

```bash
npm run dev
```

Dann im Browser **http://localhost:5173** öffnen (Chrome, Edge oder Firefox) und auf
**„Neues Spiel“** klicken.

| Befehl              | Zweck                                        |
| ------------------- | -------------------------------------------- |
| `npm run dev`       | Entwicklungsserver mit Hot Reload            |
| `npm run build`     | Typprüfung + Produktions-Build nach `dist/`  |
| `npm run preview`   | Produktions-Build lokal ansehen              |
| `npm run typecheck` | Nur TypeScript prüfen                        |
| `npm test`          | Logiktests (Großhandel, Termine, Besucher, Geräte, Ausbau, Außendienst) |

## Windows-Version (3D-Welt in Godot)

Neben der Browser-Version gibt es eine Windows-Version: 3D-Welt in Godot, Spielkern in Node, Oberfläche wie im
Browser (Stand der Migration: [MIGRATION_FORTSCHRITT.md](MIGRATION_FORTSCHRITT.md)).

Es gibt zwei getrennte Programme – vollständige Anleitung: **[BUILD_ANLEITUNG.md](BUILD_ANLEITUNG.md)**.

| | `ITCS.exe` (RELEASE, für Spieler) | `ITCS_DEV.exe` (DEV, für Entwickler) |
| --- | --- | --- |
| Bauen | `npm run release:win` | `npm run build:dev` |
| Inhalt | Spiel ohne Entwicklerfunktionen | Entwicklerfenster: Vite + Spielkern + Spielfenster, Konsole F10, Cheats, Debug F9 |
| Spielstände | `%APPDATA%\ITCompanySimulator` | `%APPDATA%\ITCompanySimulator-DEV` (Test-Spielstände) |

**Spieler:** ZIP `ITCS-<version>.zip` entpacken, `ITCS.exe` starten – beim ersten Start wahlweise installieren
(Startmenü, Desktop) oder ohne Installation spielen. Nichts weiter nötig (kein Node, Godot oder Vite). Updates
installieren sich beim Start.

**Entwickler:** `npm run build:dev` und `release\dev\ITCS_DEV\ITCS_DEV.exe` starten – oder ohne EXE `npm run dev:all`.

**Release bauen** (Godot 4.7.2 über `npm run godot:setup`):

```bash
npm run release:win -- --feed=https://github.com/<konto>/<repo>/releases/latest/download/latest.json
```

```bash
npm run release:test
```

Ergebnis in `release/<version>/`: das ZIP (Spiel und Update-Paket) und `latest.json` – beide unter der Update-Quelle
ablegen (z. B. als Dateien eines GitHub-Releases). Ohne `--feed` prüft das Spiel nicht auf Updates.

## Steuerung

| Taste       | Aktion                                       |
| ----------- | -------------------------------------------- |
| W A S D     | Bewegen                                      |
| Maus        | Umsehen                                      |
| Shift       | Rennen                                       |
| Leertaste   | Springen                                     |
| E           | Interagieren, aufheben, ablegen / Panel schließen |
| F           | Untersuchen (auch den Gegenstand in der Hand) |
| Q           | Gegenstand fallen lassen                     |
| Tab         | Firmenmenü (Dashboard, Finanzen, Inventar …) |
| ESC         | Pausemenü bzw. Computer/Panel schließen      |
| H           | Steuerungshilfe ein-/ausblenden              |
| F5          | Schnellspeichern                             |

Ein Klick ins Spiel fängt die Maus ein (Pointer Lock). Mit ESC wird sie wieder freigegeben.

## Technik

TypeScript · Vite · Three.js · Zustand · IndexedDB. Alle 3D-Modelle, Texturen und Klänge werden
prozedural erzeugt, es gibt keine externen Asset-Dateien und damit auch keine fehlenden Assets.

Leistung: Statische Geometrie wird beim Start zusammengefasst (höchstens ca. 300 Draw Calls), große Werkzeuge
werden nachgeladen. Bei schwacher Hardware in den Einstellungen Grafikqualität „Niedrig“ wählen; die
„Leistungsanzeige“ zeigt FPS und Draw Calls. Produktions-Build testen: `npm run build` und `npm run preview`.

Weitere Dokumente:

- [GAME_DESIGN.md](GAME_DESIGN.md) – vollständiges Spielkonzept
- [DEVELOPMENT.md](DEVELOPMENT.md) – Architektur, Konventionen, Erweiterung
- [PROGRESS.md](PROGRESS.md) – Entwicklungsstand, bekannte Fehler, nächste Schritte

## Hinweis für Windows-Rechner mit Anwendungssteuerung

Auf Geräten mit aktiver Windows-Anwendungssteuerung (z. B. Smart App Control / WDAC) wird die
native Rollup-Bibliothek (`rollup.win32-x64-msvc.node`) blockiert. Das Projekt verwendet deshalb
per `overrides` in `package.json` die WebAssembly-Variante `@rollup/wasm-node`. Es ist keine
weitere Einrichtung nötig.
