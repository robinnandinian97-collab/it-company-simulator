# Build-Anleitung: DEV- und RELEASE-Version

Der IT Company Simulator wird als zwei getrennte Windows-Programme gebaut:

| | **DEV** – `ITCS_DEV.exe` | **RELEASE** – `ITCS.exe` |
| --- | --- | --- |
| Für | Entwickler (nicht weitergeben) | Spieler |
| Fenster | Entwicklerfenster (Godot) + Spielfenster | Startfenster (Godot) → Spielfenster |
| Oberfläche | Vite-Entwicklungsserver (Hot Reload) aus dem Projektordner | gebaut, vom Spielkern ausgeliefert |
| Spielkern | DEV-Kern `.core-dist-dev`, Entwicklerfunktionen frei | Release-Kern, **ohne** Entwicklerfunktionen |
| Entwicklerkonsole F10, Menü, Cheats, F9-Debug | ja | **nicht enthalten** (beim Bauen entfernt) |
| Spielstände | `%APPDATA%\ITCompanySimulator-DEV\saves` (Test-Spielstände) | `%APPDATA%\ITCompanySimulator\saves` |
| Protokolle | `%APPDATA%\ITCompanySimulator-DEV\logs` (+ `sitzungen\`) | `%APPDATA%\ITCompanySimulator\logs` |
| Bauen | `npm run build:dev` | `npm run release:win` |
| Prüfen | `npm run dev:test` (und Selbsttest beim Bauen) | `npm run release:test` |

---

## 1. Architektur

```
                        ┌──────────────────────── DEV (ITCS_DEV.exe) ────────────────────────┐
                        │ Entwicklerfenster (Godot, desktop/dev-launcher)                     │
                        │   └─ startet & überwacht: DEV-Supervisor (Node, scripts/dev-supervisor.mjs)
                        │        ├─ 1. DEV-Kern bauen      ITCS_BUILD=dev → .core-dist-dev   │
                        │        ├─ 2. Vite                127.0.0.1:5173 (Hot Reload)       │
                        │        ├─ 3. Spielkern           127.0.0.1:47821 (WebSocket, Token)│
                        │        ├─ 4. Verbindungen prüfen                                    │
                        │        ├─ 5. Spielfenster        Edge-App-Fenster, DEV-Profil      │
                        │        └─ (optional) Godot-Welt  godot/ als weiterer Kern-Client   │
                        │   Status-Schnittstelle 127.0.0.1:47890 (nur mit Schlüssel)          │
                        └─────────────────────────────────────────────────────────────────────┘

                        ┌──────────────────────── RELEASE (ITCS.exe) ─────────────────────────┐
                        │ Startfenster (Godot, desktop/launcher): Updates → Spielkern (unsichtbar,
                        │ app\node\node.exe app\core\server.js) → Spielfenster (Edge-App, InPrivate).
                        │ Fenster schließen → Kern speichert und beendet sich.                 │
                        └─────────────────────────────────────────────────────────────────────┘
```

### Wie die Trennung abgesichert ist

Eine einzige Schaltstelle: die Build-Variante **`ITCS_BUILD=dev|release`** (`build-flavor.ts`).

1. **Compile-Konstante** `__ITCS_DEV__` in allen Vite-Builds (Oberfläche, Kern, Tests). Ohne Angabe gilt:
   Vite-Entwicklungsserver = `dev`, **jeder Build = `release`** – ein vergessener Parameter kann also nie Cheats in ein
   Release bringen.
2. **Oberfläche:** `src/core/Game.ts` lädt die Entwicklerwerkzeuge nur in `if (__ITCS_DEV__) import('@/dev/DevTools')`.
   Im Release ist die Bedingung `false`; Rollup entfernt den Zweig samt `src/dev/` und `src/systems/dev/`.
3. **Spielkern (lokale Schnittstelle):** Cheats sind Funktionen `dev/cheats.*` (`src/systems/dev/cheats.ts`). Das
   Funktionsregister `core/api.ts` schließt `src/systems/dev` aus; nur `core/devapi.ts` registriert sie – und das wird
   nur geladen, wenn der Kern **als DEV gebaut** (`__ITCS_DEV__`) **und mit `ITCS_BUILD=dev` gestartet** wurde. Ein
   Release-Kern antwortet auf `dev/cheats.setMoney` mit „Unbekannte oder nicht freigegebene Funktion“ – auch wenn man
   ihn mit `ITCS_BUILD=dev` startet. Zusätzlich gilt für jeden Aufruf: nur `127.0.0.1`, nur mit Sitzungs-Token.
4. **Build-Sperre:** `npm run release:win` durchsucht das fertige `app\` nach Kennungen von Entwicklercode
   (`ITCS-DEVTOOLS`, `dev/cheats`, `ENTWICKLERKERN`, …) und **bricht ab**, falls etwas gefunden wird.
   `npm run release:test` prüft dasselbe noch einmal und ruft einen Cheat am Release-Kern auf (muss scheitern).
5. **Getrennte Daten:** Der Kern wählt den Standardordner nach Variante (`ITCompanySimulator` bzw.
   `ITCompanySimulator-DEV`); Launcher und Supervisor setzen ihn zusätzlich ausdrücklich. Das DEV-Spielfenster nutzt
   ein eigenes Edge-Profil (`%LOCALAPPDATA%\ITCompanySimulator-DEV\oberflaeche`).

> Bekannte Grenze: Der Release-Kern nimmt – wie vor der Trennung – normale Spielaktionen (z. B. Store-Aktionen) über die
> lokale Schnittstelle entgegen. Sie ist auf `127.0.0.1` und das zufällige Sitzungs-Token beschränkt; wer das Token
> aus dem eigenen Spielfenster ausliest, kann seinen eigenen Einzelspieler-Spielstand verändern. Eine öffentlich
> zugängliche Entwicklerkonsole oder Cheat-Befehle gibt es im Release nicht.

---

## 2. Voraussetzungen (einmalig)

| Was | Wofür | Einrichten |
| --- | --- | --- |
| Projektordner mit `node_modules` | beide | `npm install` |
| Node.js ≥ 20 (signiert) | Bauen, DEV-Supervisor; wird in beide Versionen kopiert | nodejs.org oder vorhandene Laufzeit |
| Godot 4.7.2 | Startfenster/Entwicklerfenster exportieren | `npm run godot:setup` (oder `winget install GodotEngine.GodotEngine`, alternativ `GODOT_EXE`) |
| Godot-Exportvorlagen 4.7.2 (empfohlen) | kleinere Laufzeit für die EXE | Godot-Editor → Editor → Exportvorlagen verwalten |
| Microsoft Edge | Spielfenster | in Windows enthalten |

**Smart App Control:** Selbst kompilierte, unsignierte EXE-Dateien werden blockiert. Deshalb sind `ITCS.exe` und
`ITCS_DEV.exe` keine eigenen Programme, sondern die (signierte bzw. über ihre Reputation zugelassene) Godot-Laufzeit,
umbenannt; das eigentliche Programm steckt in der gleichnamigen `.pck`. Mit `--runtime=editor` wird statt der
Exportvorlage die signierte Godot-Programmdatei verwendet.

Ist `npm` nicht im PATH, alle `npm run …`-Befehle als `node scripts/…` bzw. mit dem vollständigen Pfad zu `node.exe`
ausführen (die Skripte nutzen immer die Node-Laufzeit, mit der sie gestartet wurden).

---

## 3. DEV-Version erstellen (`ITCS_DEV.exe`)

```bash
npm run build:dev
```

Schritte des Skripts `scripts/build-dev.mjs`:

1. DEV-Spielkern vorab bauen (`ITCS_BUILD=dev` → `.core-dist-dev/`).
2. Entwicklerfenster `desktop/dev-launcher` als `ITCS_DEV.pck` exportieren (bricht bei GDScript-Fehlern ab).
3. Godot-Laufzeit als `ITCS_DEV.exe` / `ITCS_DEV_console.exe` kopieren, `node.exe` nach `node\`.
4. `dev.json` schreiben (Projektordner, Node, Version `1.8.0-dev+<commit>`).
5. **Selbsttest** (headless): Supervisor starten, alle Verbindungen prüfen, sauber beenden, keine Prozesse übrig.
   Überspringen mit `npm run build:dev -- --no-test`.

Ergebnis: `release\dev\ITCS_DEV\ITCS_DEV.exe` – Doppelklick startet alles.

Die DEV-Version arbeitet **immer mit dem Projektordner**, aus dem sie gebaut wurde (Vite braucht Quelltext und
`node_modules`). Code-Änderungen brauchen keinen neuen DEV-Build: Oberfläche = Hot Reload, Kern = „Neu starten“
(baut den DEV-Kern neu). Nur nach Änderungen an `desktop/dev-launcher/` oder nach dem Verschieben des Projektordners
`npm run build:dev` erneut ausführen.

### Ohne EXE (Konsole)

```bash
npm run dev:all
```

Startet denselben Supervisor im Terminal; **Strg+C** beendet alles sauber. Für reines UI-Arbeiten ohne Kern genügt
weiterhin `npm run dev` (Browser-Spielstand, Entwicklerkonsole ebenfalls aktiv).

### Was beim Start passiert

1. Reste einer abgestürzten Sitzung werden beendet (nur eigene Prozesse, geprüft über `dev-session.json` und den
   Programmnamen).
2. DEV-Kern bauen → Vite starten → Spielkern starten (freie Ports werden automatisch gewählt).
3. **Verbindungsprüfung** (im Entwicklerfenster sichtbar): Kern erreichbar · Variante `dev` · WebSocket-Anmeldung mit
   Token · falsches Token abgewiesen · Entwicklerfunktionen freigegeben · Vite liefert Oberfläche und Konsole.
4. Spielfenster öffnen (Edge-App-Fenster, verbindet sich mit dem Kern).
5. Überwachung alle 2 s. Stürzt ein Prozess ab, zeigt das Entwicklerfenster eine verständliche Meldung mit Ursache,
   letzten Protokollzeilen und Pfad; „Neu starten“ startet den Dienst neu.

### Was beim Beenden passiert

Fenster schließen oder „Beenden“: Spielfenster schließen → Kern speichert und beendet sich → Godot-Welt → Vite samt
esbuild → Rückstände prüfen → Protokolle nach `logs\sitzungen\<Zeit>\` sichern (die letzten 20 bleiben).
Wird das Entwicklerfenster hart beendet (Task-Manager, Absturz), bemerkt der Supervisor das innerhalb von 2 s und
räumt selbst auf. Es bleiben keine Hintergrundprozesse zurück.

### Entwicklerfenster

| Bereich | Inhalt |
| --- | --- |
| Dienste | Vite, Spielkern, Spielfenster, Godot-Welt – Status (läuft/startet/fehler/abgestürzt), Port, PID, Clients; Neu starten/Öffnen/Schließen |
| Aktionen | Verbindungen prüfen · Protokolle öffnen · Test-Spielstände · Test-Spielstand exportieren · Spielstand importieren … · → an Release übergeben · ← regulären Spielstand laden · Beenden |
| Prüfungen / Meldungen | Ergebnis der Verbindungsprüfung; Fehler- und Absturzmeldungen |
| Protokoll | letzte Zeilen des Supervisors |

Startparameter (nach `--`): `--no-window` (Spielfenster nicht öffnen), `--godot-world` (Godot-Welt mitstarten),
`--selftest`, `--repo=DIR`, `--node=EXE`.

### Im Spiel: Entwicklerkonsole (F10) und Debug (F9)

F10 öffnet die Konsole mit **Entwickler-Menü** (Schnellknöpfe rechts), F9 die Debug-Anzeige. Unten rechts steht
immer „DEV“. Befehle (`hilfe` listet alle, Tab ergänzt, ↑/↓ Verlauf):

| Befehl | Wirkung |
| --- | --- |
| `geld 50000` · `geld +5000` · `geld -100` | Kapital setzen bzw. ändern (als Buchung „Entwicklerkonsole“) |
| `stufe 12` | Unternehmensstufe (1–50) |
| `xp 1000` | Erfahrung hinzufügen (normale Stufenlogik) |
| `ruf 100` | Reputation 0–100 |
| `item <id> [anzahl]` · `item alle 5` · `items [filter]` | Gegenstände ins Lager legen · IDs auflisten |
| `fahrzeug servicewagen\|transporter\|it-transporter` · `fahrzeug-weg <id>` · `fahrzeuge` | Firmenfahrzeug spawnen/entfernen/auflisten |
| `npc [anzahl] [rolle]` | Passanten neben dir erzeugen (draußen sichtbar), z. B. `npc 3 polizist` |
| `tp buero\|parkplatz\|strasse\|keller\|kunde:<id>` · `tp <x> <z>` · `ziele` · `pos` | Teleport, Ziele, Position |
| `god [an\|aus]` | Godmode: Kapital und Reputation sinken nicht (das Spiel hat keine Lebenspunkte) |
| `noclip [an\|aus]` · `tempo 3` | durch Wände fliegen (Leertaste/Strg) · Laufgeschwindigkeit |
| `zeit 22:00 [tag]` | Spielzeit setzen |
| `fps` · `debug` · `log [n\|leeren]` · `status` | FPS-Anzeige · Debug-Anzeige · Fehlerprotokoll · Version/Kern |
| `cheat [max]` · `speichern` · `leeren` | Stufe 10 + Kapital (max: alles freischalten) · speichern · Ausgabe leeren |

Zustandsändernde Befehle laufen über den Spielkern (`dev/cheats.*`) und landen im Test-Spielstand. Fehler, Warnungen
und unbehandelte Ausnahmen der Oberfläche werden gesammelt (`log`) und nach `logs\ui.log` geschrieben.

---

## 4. RELEASE-Version erstellen (`ITCS.exe`)

1. Version in `package.json` erhöhen (siehe Abschnitt 7).
2. Bauen:

   ```bash
   npm run release:win -- --feed=https://github.com/<konto>/<repo>/releases/latest/download/latest.json
   ```

   Ohne `--feed` prüft das Spiel nicht auf Updates. Weitere Parameter: `--out=ORDNER`, `--version=X.Y.Z`,
   `--runtime=editor`.
3. Prüfen:

   ```bash
   npm run release:test
   ```

Schritte von `scripts/release-windows.mjs` (erzwingt `ITCS_BUILD=release`):

1. Typprüfung (Oberfläche und Kern).
2. Release-Kern bauen (`.core-dist` → `app\core`), Oberfläche bauen (`app\ui`).
3. **Sperre:** `app\` auf Entwicklercode durchsuchen – Abbruch bei Fund.
4. Startfenster `desktop/launcher` als `ITCS.pck` exportieren, Laufzeit als `ITCS.exe` / `ITCS_console.exe`.
5. `node.exe` nach `app\node\`, `version.json` (Version, Variante `release`, Commit), Lizenzen, LIESMICH.
6. Signaturen prüfen, ZIP und `latest.json` (SHA-256) erzeugen.

`npm run release:test` prüft: Selbsttest des Startfensters (Kern, Spielfenster, Speichern beim Schließen) ·
Auto-Update gegen einen lokalen Server (Update, „aktuell“, manipuliertes Paket, Quelle offline, http-Quelle) ·
Installation · Signaturen · **DEV/RELEASE-Trennung** (kein Entwicklercode, Release-Kern lehnt Cheats ab, Variante,
reguläre Spielstände).

### Ergebnis und benötigte Dateien

```
release\<version>\
├── ITCS-<version>.zip        Spiel zum Weitergeben = zugleich Update-Paket
├── latest.json               Update-Feed {version, url, sha256, size, released}
└── ITCS\                     entpackte, sofort startbare Fassung
    ├── ITCS.exe              Godot-Laufzeit (Startfenster)
    ├── ITCS_console.exe      dieselbe mit Konsole (Tests, --selftest)
    ├── ITCS.pck              Startfenster/Launcher (desktop/launcher)
    ├── update.json           {"feed": "https://…/latest.json"}
    ├── LIESMICH.txt
    └── app\
        ├── version.json      {version, flavor: "release", commit, built, node, godot}
        ├── node\node.exe     Laufzeit des Spielkerns
        ├── core\server.js    Spielkern (+ assets\)
        ├── ui\               Oberfläche (index.html, assets\)
        └── LIZENZEN.txt
```

Spieler brauchen nur das ZIP: entpacken, `ITCS.exe` starten, beim ersten Start „Installieren“ (nach
`%LOCALAPPDATA%\Programs\IT-Company-Simulator`, Startmenü + Desktop) oder „Ohne Installation spielen“.

Für die DEV-Version wird benötigt: der Projektordner (Quelltext, `node_modules`, `scripts\dev-supervisor.mjs`) und
`release\dev\ITCS_DEV\` (`ITCS_DEV.exe`, `ITCS_DEV.pck`, `node\node.exe`, `dev.json`).

---

## 5. Spielstände: getrennt, Export und Import

| | DEV | RELEASE |
| --- | --- | --- |
| Spielstand | `%APPDATA%\ITCompanySimulator-DEV\saves\slot-1.json` | `%APPDATA%\ITCompanySimulator\saves\slot-1.json` |
| Sicherungen | `slot-1.json.bak1` … `.bak5` | ebenso |
| Exporte | `%APPDATA%\ITCompanySimulator-DEV\exports\test-spielstand-<Zeit>.json` | Pausemenü → Exportieren |

Im Entwicklerfenster (alle Aktionen lassen eine Sicherung `.bak1` zurück):

- **Test-Spielstand exportieren** – schreibt den aktuellen Test-Spielstand nach `exports\` und öffnet den Ordner.
- **Spielstand importieren …** – beliebige Spielstand-Datei (Version 1 oder 2) als Test-Spielstand laden.
- **→ an Release übergeben** (mit Rückfrage) – legt den Test-Spielstand nach
  `%APPDATA%\ITCompanySimulator\saves\import\`; `ITCS.exe` übernimmt ihn beim nächsten Start, der bisherige reguläre
  Stand bleibt als `.bak1` erhalten.
- **← regulären Spielstand laden** (mit Rückfrage) – kopiert den regulären Spielstand in die DEV-Version; das Original
  wird nicht verändert.

Manuell geht es auch ohne Entwicklerfenster: eine Spielstand-Datei in `saves\import\` des jeweiligen Datenordners
legen – sie wird beim nächsten Start übernommen.

---

## 6. Updates

- **Spieler (RELEASE):** Beim Start liest `ITCS.exe` die Quelle aus `update.json` (oder `--feed=`,
  `ITCS_UPDATE_FEED`), lädt bei neuerer Version das ZIP, prüft die **SHA-256-Prüfsumme**, entpackt nach `app.neu` und
  tauscht erst dann gegen `app` (alte Dateien verschwinden). Ein neues `ITCS.pck` im Paket wird nach dem Beenden
  eingesetzt. Nur `https` (bzw. `localhost` zum Testen); ist die Quelle nicht erreichbar, startet das Spiel trotzdem.
  Spielstände liegen außerhalb des Programmordners und bleiben erhalten.
- **Veröffentlichen:** `ITCS-<version>.zip` und `latest.json` aus `release\<version>\` unter der Update-Quelle
  ablegen (z. B. als Dateien eines GitHub-Releases; die Feed-URL `…/releases/latest/download/latest.json` zeigt dann
  immer auf das neueste).
- **Umstellung von 1.8 (`IT-Company-Simulator.exe`):** Alte Installationen aktualisieren ihren `app`-Ordner weiterhin
  über den Feed; das neue Startfenster heißt `ITCS.pck` und wird von alten Launchern nicht übernommen. Für den Wechsel
  einmal das neue ZIP entpacken und „Installieren“ wählen – die alten Programmdateien im Installationsordner werden
  entfernt, Verknüpfungen zeigen auf `ITCS.exe`, Spielstände bleiben.
- **Entwickler (DEV):** keine Updates nötig – die DEV-Version läuft immer gegen den aktuellen Projektordner
  (`git pull`, ggf. `npm install`, im Entwicklerfenster „Neu starten“).

---

## 7. Versionierung

- **Quelle:** `version` in `package.json` (Semantic Versioning `MAJOR.MINOR.PATCH`).
  PATCH = Fehlerbehebungen, MINOR = neue Inhalte/Funktionen (Spielstände kompatibel), MAJOR = inkompatible Änderungen
  (z. B. neues Spielstandformat – dann eine Umwandlung in `convertSave` ergänzen).
- **RELEASE:** `release:win` übernimmt die Version (oder `--version=X.Y.Z`) in `app\version.json`, Dateinamen und
  `latest.json`. Der Launcher vergleicht numerisch (`1.10.0` > `1.9.0`; Zusätze wie `-beta` werden ignoriert).
- **DEV:** `<version>-dev+<commit>` (mit `+geändert`, wenn nicht eingecheckte Änderungen enthalten sind) – steht in
  `dev.json`, im Entwicklerfenster und in den Protokollen. DEV-Builds werden nie über den Update-Feed verteilt.
- **Ablauf für ein Release:** Version erhöhen → Tests (`npm test`) → `npm run release:win -- --feed=…` →
  `npm run release:test` → Commit und Tag `vX.Y.Z` → ZIP + `latest.json` hochladen.

---

## 8. Reproduzierbarkeit

- Abhängigkeiten fest über `package-lock.json` (`npm ci` für eine saubere Installation), Godot fest auf 4.7.2,
  Exportvorlagen 4.7.2.
- Die Variante hängt nur an `ITCS_BUILD` (Release erzwingt `release`, DEV setzt `dev`) – keine weiteren Schalter.
- Jeder Build schreibt Version, Commit und Zeitpunkt (`version.json` bzw. `dev.json`); Ausgabeordner werden vor dem
  Bauen geleert.
- Beide Builds prüfen sich selbst (DEV-Selbsttest, Release-Sperre + `release:test`).

---

## 9. Tests im Überblick

| Befehl | Prüft |
| --- | --- |
| `npm test` | Logiktests inkl. `tests/dev-flavor.test.ts` (Release-Kern ohne Dev-Funktionen, DEV-Kern nur mit `ITCS_BUILD=dev`, Cheat-Logik) |
| `npm run dev:test` | Supervisor: Start, Verbindungsprüfung, Cheat über den Kern, Export/Import, Absturzerkennung + Neustart, Beenden ohne Rückstände, Ports frei, Protokolle gesichert (eigener Temp-Datenordner) |
| `npm run build:dev` | baut und führt den Selbsttest von `ITCS_DEV.exe` aus |
| `npm run release:test` | siehe Abschnitt 4 |

---

## 10. Fehlersuche

| Meldung | Lösung |
| --- | --- |
| „Projektordner nicht gefunden“ / „Node-Laufzeit nicht gefunden“ (Entwicklerfenster) | Projekt verschoben → `npm run build:dev` erneut ausführen |
| „Vite fehlt (node_modules)“ | `npm install` |
| Dienst „abgestürzt“ mit „Port ist belegt“ | andere Sitzung/Programm auf dem Port → „Neu starten“ (wählt freien Port) |
| „Der DEV-Spielkern konnte nicht gebaut werden“ | Programmfehler im Code; Details in der Meldung und in `logs\kern.log` |
| Spielfenster „nicht verbunden“ | im Entwicklerfenster „Verbindungen prüfen“, dann „Spielfenster → Schließen/Öffnen“ |
| Entwicklercode im Release gefunden (Build bricht ab) | ein Modul wird außerhalb von `if (__ITCS_DEV__)` importiert – Import in den DEV-Zweig verschieben |
| Windows blockiert die EXE | Smart App Control: Exportvorlagen neu installieren oder `--runtime=editor` |

Alle Protokolle: `%APPDATA%\ITCompanySimulator-DEV\logs` (DEV: `supervisor.log`, `vite.log`, `kern.log`, `ui.log`,
`godot.log`, `sitzungen\`) bzw. `%APPDATA%\ITCompanySimulator\logs` (RELEASE: `launcher.log`, `kern.log`).

---

## 11. Dateien der Trennung

| Datei | Aufgabe |
| --- | --- |
| `build-flavor.ts` | Variante `dev`/`release` → Konstanten `__ITCS_DEV__`, `__ITCS_FLAVOR__` |
| `vite.config.ts`, `vite.core.config.ts`, `vite.test.config.ts` | setzen die Konstanten; DEV-Kern nach `.core-dist-dev` |
| `src/dev/DevTools.ts` | Entwicklerkonsole F10, Entwickler-Menü, Debug F9, Fehlerprotokoll (nur DEV) |
| `src/systems/dev/cheats.ts`, `godmode.ts` | Cheat-Funktionen (laufen im Kern), Godmode-Wächter |
| `core/devapi.ts` | registriert `dev/cheats.*` – nur im DEV-Kern mit `ITCS_BUILD=dev` |
| `core/api.ts`, `core/server.ts`, `core/storage.ts` | Ausschluss im Register, Variante in `/health`, Datenordner je Variante |
| `scripts/dev-supervisor.mjs` | Prozesse, Prüfungen, Protokolle, Aufräumen, Status-Schnittstelle |
| `desktop/dev-launcher/` | Entwicklerfenster (`ITCS_DEV.pck`) |
| `scripts/build-dev.mjs` | baut `ITCS_DEV.exe` |
| `scripts/release-windows.mjs`, `scripts/release-test.mjs`, `desktop/launcher/` | baut/prüft `ITCS.exe` |
