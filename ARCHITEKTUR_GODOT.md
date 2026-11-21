# Architektur: Hybrid aus Godot 4 und Vite

_Stand: 19.11.2026 · Phase 1 (Bestandsaufnahme und Architektur) · Ausgangsversion 1.8_

Dieses Dokument beschreibt den Ist-Zustand des IT Company Simulators, die Zielarchitektur mit Godot 4 als
3D-Engine und Vite als Management-Oberfläche, die Schnittstelle zwischen beiden und den Migrationsplan.
Der Fortschritt wird in [MIGRATION_FORTSCHRITT.md](MIGRATION_FORTSCHRITT.md) festgehalten.

---

## 1. Bestandsaufnahme

### 1.1 Technik

| Bereich | Ist-Zustand |
|---|---|
| Sprache/Build | TypeScript (strict), Vite 6, kein Framework (DOM-Helfer `h()`), Rollup als WASM-Variante (Windows-Anwendungssteuerung) |
| Abhängigkeiten | nur `three` 0.170 (3D) und `zustand` 5 (Zustand, „vanilla“ ohne React) |
| Zustand | ein zentraler Store `gameStore` (`src/state/gameStore.ts`): `PersistedState` + Aktionen, `snapshot()`/`hydrate()` mit Standardwerten für ältere Spielstände |
| Spiellogik | `src/systems/*` – reine Funktionen auf dem Store, **ohne DOM und ohne 3D** (Ausnahme: Audio) |
| Tests | 61 Logiktests (`tests/*.test.ts`), laufen in **Node** (`npm test`) – Beleg, dass die Logik ohne Browser lauffähig ist |
| 3D | Three.js: prozedural gebaute Welt (`src/world`, ~9.600 Zeilen), Spieler in der Ich-Perspektive, eigene 2D-Kollision (Kreis gegen Boxen), Interaktion per Raycast, Item-System, statisches Batching |
| Speichern | IndexedDB im Browser (`src/systems/save/SaveSystem.ts`), ein Slot `slot-1`, `SaveGame { version: 1, savedAt, state, player }`, Autosave alle 120 s, F5 |
| Versionskontrolle | **keine** – das Projekt ist kein Git-Repository und liegt im OneDrive-Ordner |
| EXE / Updates | **nicht vorhanden** – das Spiel läuft nur als Webseite (`npm run dev` bzw. `dist/` nach `npm run build`) |

### 1.2 Umfang (Zeilen TypeScript)

| Ordner | Zeilen | Inhalt |
|---|---:|---|
| `src/systems` | 11.660 | Spiellogik (Tickets 1.618, Server 2.676, Netzwerk 1.096, Untergrund 1.302, Empfang 737, Reparatur 705, Personal 532, PC-Bau 527, Wirtschaft 374, Großhandel 360, Außendienst 323, Ausbau 192 …) |
| `src/world` | 9.611 | Three.js-Welt: Räume, Requisiten, Anbau, Keller, Parkplatz, Kundenstandorte, Fahrzeuge |
| `src/ui` | 7.984 | Oberflächen: Firmenmenü (1.774), Server-Manager (1.429), PC-Montage (920), Untergrund (886), NexOS (1.016), Netzwerk-Labor (838), Tickets, HUD, Menüs |
| `src/data` | 2.341 | Spieldaten: Hardware, Kunden, Personal, Wirtschaft, Ausbau, Fuhrpark, Untergrund, Wissen, Mails |
| `src/core` | 1.077 | `Game.ts` (Spielschleife, Modi, Zeit, Speichern, Werkzeuge öffnen), Eingabe, Event-Bus |
| `src/state`, `src/types` | 1.413 | Store, Einstellungen, Domänentypen |

### 1.3 Funktionsübersicht und künftige Zuständigkeit

Legende: **Kern** = Spiellogik/Daten (läuft im Spielkern, siehe Abschnitt 2), **Vite** = Oberfläche, **Godot** = 3D-Welt.

| Funktion (bestehend) | Wo heute | Künftig |
|---|---|---|
| Spielzeit (1 Spielminute je Sekunde, Zeitraffer), Tageswechsel, Monatsabschluss | `Game.advanceTime`, `economy.ts` | Kern (Uhr), Anzeige in Godot-HUD und Vite |
| Stufe/XP, Reputation, Meilensteine, Erfolge, Statistik | `gameStore`, `missions`, `achievements` | Kern; Anzeige Vite + Godot-HUD |
| Aufträge/Tickets (Fernwartung, Werkstatt, PC-Bau, Netzwerk-, Server-, Sicherheits-, Außendienstprojekte), Fristen, Rechnung, Ursachendokumentation | `tickets/*` | Kern; Verwaltung Vite; Ausführung je Art (s. u.) |
| Fernwartung (Kommandozeile beim Kunden) | `tickets/remoteShell`, NexOS | Kern + Vite (NexOS bleibt HTML) |
| PC-Montage (Bauteile, POST, BIOS, Installation, Treiber, Belastungstest, 3D-Vorschau) | `pcbuild/rules`, `ui/pcbuild` | Kern + Vite (Fenster bleibt HTML); Werkbank als Objekt in Godot öffnet es |
| Netzwerk-Labor (Topologie, VLAN, DHCP, Routing, Firewall, DNS) | `network/*`, `ui/netlab` | Kern + Vite |
| Server-Manager (AD, GPO, DNS, DHCP, Hyper-V, Backup, Linux), Sicherheit, Vorfälle | `server/*`, `ui/server` | Kern + Vite |
| Firmenmenü: Dashboard, Aufträge, Kunden, Mitarbeiter, Finanzen, Inventar, Großhandel, IT-Labor, Wissen, Firmenentwicklung, Statistik, Einstellungen | `ui/manage` | Vite |
| Finanzen: Buchungen, Strom/Miete/Gehälter, Kredite, Wartungsverträge, Stundensatz, GuV, Steuer | `economy/*` | Kern + Vite |
| Personal: Bewerber, Einstellung, Zufriedenheit, Weiterbildung, Delegation, Sitzplätze | `staff/*` | Kern + Vite; Mitarbeiter als Figuren in Godot |
| Lager/Ersatzteile, Großhandel (Sofort/Katalog, Lieferzeiten, Liefermails), Lagerkapazität | `wholesale`, `inventory` | Kern + Vite; Ware/Kisten als Objekte in Godot |
| Empfang: Terminkalender, spontane Besucher (NPC, Klingel, Gespräch), Geräteannahme mit Protokoll, Abholung | `reception/*`, `repair/devices` | Kern; NPCs, Tür, Theke in Godot; Formulare als Godot-UI oder Vite-Panel |
| Werkstatt: Kundengeräte tragen, Montageplatz, Diagnose (Prüfschritte), Prüfstand | `items`, `repair`, `world/rooms/workshop` | Kern (Status, Diagnose) + Godot (Objekte, Tragen) |
| Unternehmensausbau (Anbau Ost, Räume, Einrichtung per Kiste, zwei Montageplätze, Lounge) | `company/expansion`, `world/rooms/annex` | Kern + Godot (Gebäude) + Vite (Kauf) |
| Außendienst (Fahrzeuge, Ladung, Fahrten, Kundenstandorte, Servicebericht) | `field/*`, `world/rooms/field|sites` | Kern + Godot (echtes Fahren, Stadt, GPS) + Vite (Fuhrpark) |
| Geheimer Keller / fiktive Untergrundwirtschaft (Phase 14) | `underground/*`, `ui/underground` | Kern + Vite; Kellerraum in Godot |
| NexOS (Mail, Tickets, Terminal, Firmenübersicht, Wissen, Notizen) | `ui/os` | Vite |
| Info-Panels, Lernhinweise, HUD, Benachrichtigungen, Sound | `ui/*`, `audio` | Godot-HUD (Spielwelt) + Vite (Panels); Sound in Godot |
| Speichern/Laden, Einstellungen | `save`, `settings` | Kern (eine Datei), Einstellungen getrennt nach Client |
| Cheats (`?cheat`, `?cheat=max`) | `src/dev/cheat.ts` | Kern (Debug-Befehl) |

### 1.4 Was das für die Migration bedeutet

1. **Die Spiellogik ist bereits „engine-unabhängig“.** Store und Systeme laufen ohne Browser (bewiesen durch die
   Tests). Sie müssen nicht in GDScript neu geschrieben werden – das wäre der größte Fehler dieser Migration
   (doppelte Logik, zwei Wahrheiten, ~12.000 Zeilen Neuentwicklung).
2. **Die Oberfläche ist eng an die Logik gekoppelt:** 14 UI-Dateien rufen rund 190 Systemfunktionen direkt und
   synchron auf (z. B. `const err = acceptTicket(id)`). Eine Schnittstelle muss das berücksichtigen (Abschnitt 3.4).
3. **Die 3D-Welt wird in Godot neu gebaut**, nicht übersetzt: Three.js-Code lässt sich nicht nach Godot portieren.
   Übernommen werden Grundriss, Interaktionen und deren Logikaufrufe.
4. **Positionen sind welt-spezifisch** (Gegenstände, Geräte, Kisten, Fahrzeuge, Spieler in Three.js-Koordinaten).
   Beim Übergang werden sie auf definierte Ankerpunkte abgebildet (Abschnitt 4.3).
5. **Es gibt noch kein Release-System** – Abschnitt 6 plant es neu.
6. **Absicherung fehlt:** Ohne Git und mit Projekt im OneDrive-Ordner ist eine größere Migration riskant
   (keine Rückkehr zu einem Stand, OneDrive-Sync von Godot-Importcache und `node_modules`). Abhilfe in Phase 2, Schritt 0.

---

## 2. Zielarchitektur

```
┌──────────────────────────── Spieler-PC (Windows) ─────────────────────────────┐
│                                                                               │
│  ┌──────────── Launcher / Desktop-Hülle (Electron) ───────────────┐           │
│  │                                                                │           │
│  │  Hauptprozess = SPIELKERN (Node, TypeScript)                   │           │
│  │  ─ gameStore + src/systems + src/data (unverändert, geteilt)   │           │
│  │  ─ Spieluhr, Tages-/Monatsverarbeitung, Autosave               │           │
│  │  ─ EINZIGE Datenquelle: saves/slot-1.json                      │           │
│  │  ─ WebSocket-/HTTP-Schnittstelle 127.0.0.1:47811 (+ Token)     │           │
│  │        ▲                         ▲                             │           │
│  │        │ WebSocket (JSON)        │ WebSocket (JSON)            │           │
│  │  ┌─────┴─────────────┐   ┌───────┴───────────────────────┐     │           │
│  │  │ Fenster: Vite-UI  │   │ Godot-4-Spiel (eigener Prozess)│◄────┘ startet  │
│  │  │ Firmenmenü, NexOS,│   │ 3D-Welt, Spieler, Fahrzeuge,   │                │
│  │  │ PC-Montage, Labor,│   │ Verkehr, GPS, Kunden, Werkstatt│                │
│  │  │ Server-Manager …  │   │ HUD                            │                │
│  │  └───────────────────┘   └────────────────────────────────┘                │
│  └────────────────────────────────────────────────────────────────┘           │
└───────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Kernentscheidung: ein autoritativer „Spielkern“

- Der **Spielkern** ist ein Node-Prozess, der den vorhandenen `gameStore` und alle `src/systems` **unverändert**
  ausführt. Er besitzt die Spieluhr, verarbeitet Tage/Monate, speichert und ist die **einzige Datenquelle**.
- **Godot** und die **Vite-Oberfläche** sind gleichberechtigte **Clients**. Beide lesen denselben Zustand und
  lösen Änderungen nur über Befehle an den Kern aus. Keiner der beiden speichert eigene Spieldaten.
- Damit gilt automatisch: Repariert der Spieler in Godot einen Laptop mit einer SSD, ruft Godot die Systemfunktion
  im Kern auf, der Kern verringert `inventory['ssd-500']`, und beide Clients bekommen die Änderung im selben Moment.

**Verworfene Alternativen**

| Alternative | Warum nicht |
|---|---|
| Logik in GDScript neu schreiben | ~12.000 Zeilen doppelt, zwei Wahrheiten, alle Tests neu, hohes Fehlerrisiko |
| Vite-Seite bleibt Hauptinstanz, Godot fragt sie ab | Spiel hängt davon ab, dass ein Browserfenster offen ist; Browser kann keinen Server bereitstellen; Speicherort IndexedDB ist an den Browser gebunden |
| Godot ist Hauptinstanz, Vite liest Godot-Daten | Logik müsste nach Godot – siehe erste Zeile |
| Gemeinsame Datei, beide schreiben direkt | Schreibkonflikte, keine Echtzeit-Aktualisierung |

### 2.2 Aufgabenteilung

| Kern (TypeScript, Node) | Vite-Oberfläche (HTML/TS) | Godot 4 (GDScript) |
|---|---|---|
| Zustand, Regeln, Zufall, Zeit | Firmenmenü und alle Management-Fenster | 3D-Welt, Gebäude, Innenräume, Stadt |
| Tickets, Kunden, Wirtschaft, Personal, Lager | NexOS, PC-Montage, Netzwerk-Labor, Server-Manager, Untergrund-Oberfläche | Third-Person-Spieler, Interaktion, Tragen |
| Speichern, Migration alter Spielstände | Formulare (Annahmeprotokoll, Berichte), sofern nicht in Godot nachgebaut | Fahrzeuge mit Physik, KI-Verkehr, Ampeln |
| Befehls-Schnittstelle, Ereignisse | Einstellungen der Oberfläche | GPS/Minimap, Kundenbesuche, mobile Werkstatt |
| Tests (bestehende 61 + Schnittstellentests) | – | HUD, Sound, Grafik, Tag/Nacht |

Die heutige Three.js-Welt bleibt während der Migration **unverändert lauffähig** (Web-Version), bis die Godot-Welt
alle Funktionen abdeckt. Erst dann wird sie eingefroren – nicht gelöscht.

---

## 3. Schnittstelle Kern ↔ Clients

### 3.1 Transport

- **WebSocket** auf `ws://127.0.0.1:47811/ws` (nur Loopback, nie `0.0.0.0`). Godot 4 bringt `WebSocketPeer` mit,
  Node einen Server per eingebautem `http` + kleiner WebSocket-Implementierung (oder Paket `ws` – Entscheidung in
  Phase 2; neue Abhängigkeiten nur nach Rücksprache).
- **HTTP** auf demselben Port für: `GET /health`, `GET /save/export`, `POST /save/import`, Auslieferung der Vite-
  Oberfläche (`/ui/…`, gebaut mit `vite build`).
- **Sicherheit:** Beim Start erzeugt der Kern ein zufälliges Token und übergibt es Godot (Startparameter) und der
  Oberfläche (URL-Fragment). Ohne Token keine Verbindung – so kann keine andere lokale Webseite Befehle senden.

### 3.2 Nachrichten (JSON, Protokollversion 1)

| Richtung | Typ | Inhalt |
|---|---|---|
| Client → Kern | `hello` | `{ role: 'godot' \| 'ui', protocol: 1, token }` |
| Kern → Client | `snapshot` | vollständiger `PersistedState` + `rev` (Versionszähler) + Uhr |
| Kern → Client | `patch` | geänderte Teilbereiche seit `rev` (oberste Schlüssel des Zustands, z. B. `inventory`, `tickets`) |
| Client → Kern | `call` | `{ id, fn: 'tickets.acceptTicket', args: [...] }` – nur Funktionen aus einer Freigabeliste |
| Kern → Client | `result` | `{ id, ok, value \| error }` (Rückgabewert der Systemfunktion, z. B. Fehlermeldung) |
| Kern → Client | `event` | Ereignisse des Event-Busses: `notify`, `sound`, `room:changed` … |
| Client → Kern | `clock` | Godot meldet, ob gespielt wird (Uhr läuft) – ersetzt „Pointer Lock aktiv“ |
| Client → Kern | `pose` | Spielerposition/-fahrzeug (gedrosselt, z. B. 2×/s) für Speichern und GPS |

- **Patches nach Teilbereich:** Der Store aktualisiert Teilbereiche unveränderlich (neue Objekte). Der Kern
  vergleicht nach jeder Änderung die obersten Schlüssel per Referenz und sendet nur geänderte Bereiche. Das ist
  einfach, robust und reicht für die Datenmengen des Spiels.
- **Freigabeliste:** Ein Register `core/api.ts` bildet Namen auf die exportierten Funktionen der Systemmodule und
  Store-Aktionen ab. Nur dort eingetragene Funktionen sind aufrufbar.
- **Schema:** Die Nachrichtentypen werden als JSON-Schema unter `shared/schemas/` abgelegt und aus den
  TypeScript-Typen erzeugt; Godot prüft die Protokollversion beim `hello`.

### 3.3 Godot-Seite

- Autoload `CoreClient.gd`: Verbindung, Wiederverbindung, Token, Zustandsspiegel (`Dictionary`), Signale
  `state_changed(keys)`, `event(name, data)`, Methode `call_core(fn, args) -> Variant` (await).
- Godot-Objekte lesen nur aus dem Spiegel und rufen Kernfunktionen auf – sie halten keine eigenen Spieldaten außer
  rein visuellen Zuständen (Animation, Physik).

### 3.4 Vite-Oberfläche im Hybridbetrieb

Die Oberfläche ruft Systemfunktionen synchron auf und erwartet sofort ein Ergebnis. Statt ~190 Aufrufstellen
umzuschreiben, bekommt sie einen **Client-Modus**:

1. Der lokale `gameStore` wird zum **Spiegel**: Er wird aus `snapshot`/`patch` des Kerns befüllt.
2. Systemfunktionen werden über einen Vite-Alias im Hybrid-Build durch **Weiterleitungen** ersetzt: Die Funktion
   läuft lokal (sofortige Rückmeldung wie heute) **und** wird als `call` an den Kern gesendet.
3. Der Kern führt sie verbindlich aus; sein Ergebnis überschreibt den Spiegel (Abgleich nach dem Prinzip
   „Vorhersage + Korrektur“). Weicht ein Zufallsergebnis lokal ab, wird es Millisekunden später korrigiert.
4. Die Web-Version (ohne Kern) bleibt als eigener Modus erhalten – `npm run dev` funktioniert wie bisher.

Dieser Weg wird in Phase 3 mit einem Prototyp geprüft. Gelingt er nicht sauber, ist die Ausweichlösung, die
Aufrufstellen schrittweise auf `await core.call(...)` umzustellen (mehr Arbeit, aber eindeutig).

---

## 4. Gemeinsame Datenhaltung

### 4.1 Speicherort und Format

- Datei `%APPDATA%\ITCompanySimulator\saves\slot-1.json`, geschrieben **nur** vom Kern.
- Atomar speichern (temporäre Datei + Umbenennen), dazu die letzten 5 Sicherungen (`slot-1.bak1…5`).
- Format **SaveGame Version 2**: `{ version: 2, savedAt, state: PersistedState, player: { world: 'godot', position, rotation, vehicleId, inVehicle } }`.
  `state` bleibt das bekannte Format – `hydrate()` mit Standardwerten für ältere Stände funktioniert weiter.
- Autosave wie bisher (alle 120 s, beim Beenden, F5 in beiden Clients).

### 4.2 Übernahme bestehender Spielstände

Der heutige Spielstand liegt in der IndexedDB des Browsers (pro Adresse/Port getrennt). Übernahme in zwei Schritten:

1. Die **Web-Version** erhält „Spielstand exportieren“ (JSON-Datei) und „Spielstand importieren“ – kleine,
   risikoarme Ergänzung; nützt auch ohne Godot als Sicherung.
2. Der Kern liest beim ersten Start eine exportierte Datei (`POST /save/import` oder Datei in `saves/import/`) und
   übernimmt sie als `slot-1.json` (Version 1 → 2).

### 4.3 Positionen

Logische Zustände (Geld, Aufträge, Lager, Gerätestatus …) werden 1:1 übernommen. Positionen aus der Three.js-Welt
passen nicht zur neuen Godot-Welt. Deshalb:

- Godot-Orte werden über **Ankerpunkte** beschrieben (`anchor: 'reception.counter.2'`, `vehicle.bench`, `parking.3`).
  Der Kern speichert Anker statt freier Koordinaten, wo das sinnvoll ist (Geräte, Kisten, Fahrzeuge).
- Bei der Übernahme werden alte Koordinaten auf den nächstliegenden Anker des jeweiligen Raums abgebildet;
  der Spieler startet am Firmeneingang.

---

## 5. Spielzeit, Fahrten und Welt

- **Die Uhr gehört dem Kern.** Godot meldet per `clock`, ob aktiv gespielt wird; Menüs in Vite halten die Uhr wie
  bisher nicht an (bestehende Regel).
- **Fahrten** sind künftig echtes Fahren durch die Stadt (keine Teleportation). Die bisherige Fahrt-Funktion
  (`travel`, Zeitsprung) wird durch „Ankunft erkannt“ ersetzt: Godot meldet `field.arrive(kunde)`, sobald der
  Transporter auf dem Kundenparkplatz steht.
- **Maßstab:** Die Stadt ist verkleinert (Fahrzeit wenige Minuten statt realer Kilometer); Kilometerkosten werden
  aus der gefahrenen Strecke berechnet.
- **Kundenadressen:** Jeder Kunde bekommt ein Grundstück in der Stadt (`shared/data/world-sites.json`, gelesen von
  Kern und Godot). Auftrag → GPS-Ziel ist das Grundstück des Kunden.

---

## 6. Windows-Release und Updates

> **Umgesetzt in Phase 11 – anders als hier ursprünglich geplant:** kein Electron, sondern ein Launcher als
> Godot-Spielpaket in der signierten Godot-Laufzeit, Spielkern im mitgelieferten (signierten) Node, Oberfläche im
> App-Fenster von Microsoft Edge (vom Kern ausgeliefert), Updates über `latest.json` + ZIP mit SHA-256.
> Grund: Smart App Control blockiert unsignierte EXE-Dateien (eigener Launcher, Installer) – Electron/NSIS bräuchten
> ein Code-Signing-Zertifikat und zusätzliche Downloads. Details: MIGRATION_FORTSCHRITT.md, Phase 11.
> Der ursprüngliche Plan bleibt unten zur Nachvollziehbarkeit stehen.

**Ursprüngliche Empfehlung: Electron als Launcher und Desktop-Hülle.**

- Der Electron-**Hauptprozess** ist der Spielkern (Node ist eingebaut – keine Extra-Laufzeit).
- Das Electron-**Fenster** zeigt die Vite-Oberfläche (gleiche Dateien wie im Web).
- Electron startet die **Godot-EXE** (exportiert mit den Godot-Exportvorlagen, kein Godot für den Spieler nötig) als
  Kindprozess und übergibt Port und Token.
- **Ein Installer** (NSIS über `electron-builder`) und **automatische Updates** beim Start (`electron-updater`,
  Quelle z. B. GitHub Releases oder ein eigener Webspace). Godot-Teil und Oberfläche sind im selben Paket und werden
  gemeinsam aktualisiert.
- Spielstände liegen außerhalb des Programmordners und überstehen Updates.

**Offene Frage für Phase 2 (Prototyp):** Wie wird die Oberfläche im Spiel angezeigt?
(a) Electron-Fenster rahmenlos über dem Godot-Fenster (Tab öffnet es) oder
(b) Webansicht direkt in Godot (GDExtension auf Basis von WebView2, z. B. „godot-wry“).
(b) ist schöner (ein Fenster), hängt aber von einer Erweiterung eines Drittanbieters ab. Beide werden im Prototyp
getestet, danach wird entschieden.

**Alternativen:** Tauri (kleiner, aber Kern bräuchte eine separate Node-Laufzeit), reiner Godot-Export mit
mitgeliefertem Node (`node.exe`) und Webansicht in Godot. Das bestehende Web-Release bleibt unverändert, bis die neue
Architektur getestet ist.

---

## 7. Projektstruktur (Ziel)

Angepasst an das vorhandene Projekt – der bestehende Code bleibt an seinem Ort, damit Imports (`@/…`), Tests und
Dokumentation gültig bleiben:

```
IT Simulator/
├── src/                     bestehende Vite-App (unverändert; erhält später den Client-Modus)
├── tests/                   bestehende Logiktests (+ Schnittstellentests)
├── core/                    NEU: Spielkern (Node) – nutzt src/state, src/systems, src/data
│   ├── server.ts            HTTP + WebSocket, Token, Clients
│   ├── api.ts               Freigabeliste der aufrufbaren Funktionen
│   ├── sync.ts              Snapshot/Patch, Revisionen
│   ├── clock.ts             Spieluhr (aus Game.advanceTime herausgelöst)
│   └── storage.ts           Speichern in Datei, Sicherungen, Import/Migration
├── shared/                  NEU: gemeinsame Verträge
│   ├── schemas/             JSON-Schemas des Protokolls
│   └── data/                Weltdaten, die Kern und Godot lesen (Grundstücke, Anker)
├── godot/                   NEU: Godot-4-Projekt (project.godot)
│   ├── scenes/              world/, buildings/, vehicles/, characters/, ui/
│   ├── scripts/             autoload/ (CoreClient), player/, vehicles/, traffic/, gps/, interaction/
│   ├── assets/              Modelle, Texturen, Sounds (nur lizenzfreie Quellen, Herkunft in assets/LIZENZEN.md)
│   └── addons/              ggf. Erweiterungen
├── desktop/                 NEU (Phase 11): Electron-Hülle, Launcher, Updater
├── docs/
├── ARCHITEKTUR_GODOT.md
└── MIGRATION_FORTSCHRITT.md
```

Der vorgeschlagene Unterordner `/bestehendes-vite-projekt` wird **nicht** angelegt: Ein Verschieben von `src/` würde
alle Pfade, Tests und Dokumente brechen, ohne Nutzen zu bringen.

---

## 8. Migrationsplan

Jede Phase endet mit Tests, Fehlerbehebung, Eintrag in `MIGRATION_FORTSCHRITT.md` und einer Prüfung, dass die
bestehende Web-Version weiter funktioniert (`npm test`, `npm run build`, Kurztest im Browser).

| Phase | Inhalt | Ergebnis / Abnahme |
|---|---|---|
| **1** | Bestandsaufnahme, Architektur (dieses Dokument) | ✅ Dokumente, Entscheidung Kern + Clients |
| **2** | **Schritt 0: Absicherung** – Git-Repository anlegen, `.gitignore` (node_modules, dist, .test-dist, godot/.godot), erster Commit; Projekt möglichst aus dem OneDrive-Ordner lösen bzw. Ausschluss einrichten. Dann: Godot installieren (Version festlegen), leeres Godot-Projekt unter `godot/`, Kern-Gerüst `core/` mit `/health`, WebSocket-Echo; **Prototyp**: Godot-Würfel zeigt Firmengeld aus dem Kern | Godot verbindet sich, zeigt Live-Wert; Web-Version unverändert |
| **3** | Gemeinsame Daten: Kern führt Store + Systeme aus, Uhr, Speichern in Datei, Snapshot/Patch, Freigabeliste; Export/Import in der Web-Version; Client-Modus der Vite-Oberfläche (Prototyp „Vorhersage + Korrektur“) | Änderung in Vite sofort in Godot sichtbar und umgekehrt (Beispiel SSD); alter Spielstand übernommen; neue Schnittstellentests |
| **4** | 3D-Welt in Godot: Firmengebäude (Grundriss wie heute), Außenparkplatz mit Stellplätzen, Straßennetz, Kreuzungen, Gehwege, Wohn- und Geschäftsviertel, Grün, Beleuchtung, Schilder | begehbar, Kollision, Performance-Messung |
| **5** | Third-Person-Spieler (laufen, rennen, interagieren, Türen, tragen), Fahrzeuge (`VehicleBody3D`, Ein-/Aussteigen, Kamera) | Fuhrpark aus dem Kern erscheint auf dem Parkplatz und ist fahrbar |
| **6** | KI-Verkehr: Fahrspuren als Pfade, Kreuzungslogik, Ampeln, Abstandhalten, Ausweichen | stabiler Verkehr ohne Durchdringen |
| **7** | GPS: Minimap, Route über den Straßengraphen (A*), Entfernung, Neuberechnung | Auftrag → Route zum Kunden, keine Teleportation |
| **8** | Kundenbesuche: parken, aussteigen, klingeln, Kunde öffnet, Dialog, Auftrag startet; verschiedene Gebäude und Kunden | Ablauf an echten Kundengrundstücken |
| **9** | Mobile Werkstatt: begehbarer Transporter, Arbeitsbank, Regale, Schubladen; Gerät abholen, im Transporter reparieren (nutzt die Diagnose/Reparatur des Kerns) | Laptop-Beispiel vollständig |
| **10** | Grafik: PBR-Materialien, Beleuchtung, Schatten, Reflexionen (SDFGI/SSR je nach Leistung), Tag/Nacht aus der Kern-Uhr, LOD, Occlusion Culling | Zielbildrate auf Mittelklasse-PC |
| **11** | Windows-Release: Electron-Hülle, Godot-Export, Installer, Auto-Update, Spielstandpfad | eine EXE, Update beim Start |

Die Management-Fenster (Firmenmenü, NexOS, PC-Montage, Labor, Server-Manager, Untergrund) werden **nicht** in Godot
nachgebaut, sondern aus Godot heraus geöffnet (Abschnitt 6, offene Frage).

---

## 9. Dateien, die erstellt oder verändert werden

| Phase | Neu | Geändert (klein, risikoarm) |
|---|---|---|
| 1 | `ARCHITEKTUR_GODOT.md`, `MIGRATION_FORTSCHRITT.md` | – |
| 2 | `.gitignore`-Ergänzungen, `godot/project.godot` + Grundszene, `godot/scripts/autoload/CoreClient.gd`, `core/server.ts`, `vite.core.config.ts` (Build des Kerns wie der Testbuild), npm-Skript `core` | `package.json` (Skripte) |
| 3 | `core/api.ts`, `core/sync.ts`, `core/clock.ts`, `core/storage.ts`, `shared/schemas/*.json`, `src/net/client.ts` (Client-Modus), Tests `tests/core-*.test.ts` | `SaveSystem.ts` (Export/Import), `Game.ts` (Uhr auslagerbar, Hybrid-Schalter), `Menus.ts` (Export-Knopf), `vite.config.ts` (Hybrid-Alias) |
| 4–10 | Szenen, Skripte, Assets unter `godot/`; `shared/data/world-sites.json` | `field/fieldservice.ts` (Ankunft statt Zeitsprung), Anker statt Koordinaten in Ausbau/Geräten/Fahrzeugen |
| 11 | `desktop/` (Electron-Hauptprozess, Builder-Konfiguration, Updater) | `README.md` (Installation) |

Neue Abhängigkeiten (z. B. `ws`, `electron`, `electron-builder`, `electron-updater`) werden erst in der jeweiligen
Phase und nach Rückfrage hinzugefügt.

---

## 10. Risiken und offene Entscheidungen

| Risiko / Frage | Umgang |
|---|---|
| Umfang: Stadt, Verkehr, GPS, NPCs, Innenräume, realistische Grafik sind zusammen ein mehrmonatiges Vorhaben | strikt phasenweise; jede Phase liefert etwas Spielbares; Web-Version bleibt bis zum Schluss spielbar |
| Realistische Modelle/Texturen | lizenzfreie Quellen (z. B. Kenney, Quaternius, Poly Haven, ambientCG), Herkunft dokumentieren; keine Inhalte bestehender Spiele nachbauen |
| Godot nicht installiert, Exportvorlagen nötig | Installation in Phase 2 (offizielle Downloads), Version im Projekt festhalten |
| Windows-Anwendungssteuerung blockiert native Module (bekannt aus `rollup`) | Kern ohne native Node-Module planen; Electron/Godot-Startbarkeit im Prototyp prüfen |
| Projekt im OneDrive-Ordner, kein Git | Phase 2, Schritt 0 (vor jeder weiteren Änderung) |
| Oberfläche im Spiel: zweites Fenster vs. Webansicht in Godot | Prototyp in Phase 2, Entscheidung danach |
| Synchrone UI-Aufrufe | Client-Modus „Vorhersage + Korrektur“, Ausweichweg `await` |
| Godot-Sprache | GDScript (typisiert): kein .NET nötig, kleinere Exporte, schnell iterierbar |
