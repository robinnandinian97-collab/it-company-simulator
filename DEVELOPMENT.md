# Entwicklung

## Projektstruktur

```
src/
├── main.ts                    Einstiegspunkt, WebGL-Prüfung, Fehleranzeige
├── core/
│   ├── Game.ts                Spielschleife, Modi, Pointer-Lock, Zeit, Speichern, Raumerkennung
│   ├── Input.ts               Tastatur/Maus (gehaltene + frisch gedrückte Tasten)
│   ├── EventBus.ts, events.ts Typisierter Event-Bus (notify, ui:open-*, room:changed)
│   ├── pointerLock.ts         Pointer-Lock mit Fehlerbehandlung
│   └── format.ts              Geld, Uhrzeit, Wochentag, IDs
├── state/
│   ├── gameStore.ts           Zentraler Zustand (Zustand/vanilla) + Aktionen + Snapshot/Hydrate
│   └── settings.ts            Einstellungen + Standardwerte
├── types/
│   ├── domain.ts              Domänentypen (Ticket, Employee, HardwareComponent, NetworkHost …)
│   └── ui.ts                  Datenmodell des Info-Panels
├── data/                      Spieldaten: Hardware, Netzwerk-Hosts, Mails, Wissensartikel;
│                              building.ts + city.ts: Firmengebäude und Stadt für die Godot-Welt
├── physics/CollisionWorld.ts  2D-Kollision Kreis gegen AABB (XZ-Ebene)
├── player/PlayerController.ts First-Person-Steuerung, Springen, Kopfwippen
├── interaction/InteractionSystem.ts  Raycast-Ziel, Verdeckung, Auswahlrahmen
├── systems/
│   ├── save/SaveSystem.ts     IndexedDB (Stores: saves, meta)
│   ├── missions/missions.ts   Ziele mit Belohnungen
│   ├── items/ItemSystem.ts    Bewegliche Gegenstände: aufheben, tragen (View-Model), ablegen, Einrastpunkte
│   ├── schedule/schedule.ts   Zeitgesteuerte Ereignisse (einmalig, per Flag)
│   ├── audio/AudioSystem.ts   Prozedurale Soundeffekte + Raumklang (Web Audio)
│   ├── network/model.ts       Netzwerk-Datenmodell (Geräte, Ports, Links, Konfiguration), Gerätefabrik
│   ├── network/sim.ts         Simulation: L2/VLAN, DHCP, L3-Routing, NAT, Firewall, DNS, Dienste, Verbindungstests
│   ├── network/exercises.ts   Laborübungen und Kundenprojekte (Ausgangstopologie, Ziele, Hilfen)
│   ├── server/model.ts        Server-Datenmodell (AD, Freigaben, GPO, DNS, DHCP, Hyper-V, Backup, Linux), Bausteine
│   ├── server/logic.ts        Fachlogik: effektive Rechte, RSoP, DHCP-Auswertung, DNS, VM-Ressourcen, Backup, Alarme
│   ├── server/linux.ts        Bash-Simulation (Dateisystem, Rechte, Benutzer, systemd, journalctl)
│   ├── server/tasks.ts        Server-Übungen, Kundenaufträge, eigene Firmenumgebung
│   ├── server/security.ts     Sicherheitsmodell, Audit, Maßnahmen (Updates, Isolation, Wiederherstellung)
│   ├── server/secTasks.ts     Sicherheitsübungen und mehrstufige Sicherheitsprojekte
│   ├── server/incidents.ts    Vorfälle der eigenen Firma (Entstehung, Eskalation, Reaktion des Personals)
│   ├── tickets/scenarios.ts   Auftragsvorlagen (Kundentext, Ausgangszustand, Lösungsbedingung, Ursachen, Hilfen)
│   ├── tickets/remoteShell.ts Fernwartungs-Kommandozeile mit Netz-, AD- und Druckermodell
│   ├── tickets/tickets.ts     Lebenszyklus, Fristen, Rechnung, Kundenbeziehung, Zufallsgenerator
│   ├── pcbuild/rules.ts       PC-Building: Datenmodell, Einbau-/Ausbauregeln, POST, BIOS/OS-Anforderungen,
│   │                          Treiber, Belastungstest (reine Logik, ohne Darstellung)
│   ├── economy/finance.ts     Personalkosten, Kredite, Wartungsverträge, Stundensatz, Monatsabschluss (GuV, Steuer)
│   ├── staff/staff.ts         Bewerber, Einstellung/Kündigung, Zufriedenheit, Weiterbildung, Delegation, IT-Betrieb
│   ├── wholesale/wholesale.ts Großhandel: Sofort-Sortiment, Katalog, Warenkorb, Bestellung, Lieferungen, Liefermails
│   ├── reception/appointments.ts  Terminkalender des Empfangs (Erzeugung je Tag, Anzeige inkl. Lieferungen/Fristen)
│   ├── reception/visitors.ts  Spontane Besucher: Erzeugung je Tag, Ankunft/Geduld, Gespräch → Ticket/Termin/Vertrag
│   ├── repair/devices.ts      Geräteannahme: Kundengeräte, Fehlerbilder, Diagnose, Reparaturstatus, Abholung/Bezahlung
│   ├── company/expansion.ts   Gebäudeausbau: Anmieten, Einrichtung, Kapazitäten, Kosten, zwei Montageplätze
│   ├── field/fieldservice.ts  Außendienst: Fahrzeuge, Ladung, Fahrten, Arbeit beim Kunden, Servicebericht
│   ├── underground/           Geheimer Keller (fiktive Untergrundwirtschaft, ab Stufe 10):
│   │   ├── model.ts           reine Helfer: Zufall, Wechselkurs, Ausbau-Fähigkeiten, Werte, Marktangebote
│   │   ├── underground.ts     Kauf, Wallet, Marktplatz/Bestellung/Lieferung, Verkauf, Umbuchung, Ausbau, Kosten,
│   │   │                      processUnderground() (Store-Kette)
│   │   ├── bench.ts           Arbeitsbank: untersuchen, zerlegen, Teile tauschen (Kompatibilität), reparieren
│   │   ├── hacking.ts         Ziel-Wallets und abstraktes Rätsel-Minispiel (Planung + Auswertung)
│   │   └── risk.ts            Ermittlungsdruck, Ermittlungen, Razzia, Zufallsereignisse, Protokoll
│   └── economy/economy.ts     Tages-/Monatsabrechnung, Kennzahlen (Kosten/Tag, Reichweite, Tagesumsatz)
├── world/
│   ├── World.ts               Renderer, Nachbearbeitung, Licht/Schatten, Grafikeinstellungen, Aufbau aller Räume
│   ├── graphicsProfile.ts     Grafikeinstellungen → technische Werte (rein, getestet)
│   ├── animation.ts           Drehende Teile (Lüfter) ohne eigenen Updater
│   ├── layout.ts              Grundriss, Raumgrenzen, Spawnpunkt
│   ├── structure.ts           Wände (Türen/Fenster/Glas, Steckdosen/Schalter), Böden, Decken, Licht, Kabelkanal,
│   │                          Schiebetüren, Schilder
│   ├── materials.ts, textures.ts, screens.ts  PBR-Materialien, prozedurale Canvas-Texturen + Detailkarten,
│   │                          Bildschirminhalte (teils animiert)
│   ├── helpers.ts             box/boxGeoUV/cyl/place, Geometrie-Cache
│   ├── props/                 Prozedurale Modelle: furniture, computers, hardware, network, parts (Lüfter, Lochblech)
│   ├── characters/            Figurenbaukasten: build (Modell + Rig), face (Canvas-Gesichter), poses (rein),
│   │                          animator (Bewegung, Mimik), behaviour (rein: Tätigkeiten, Besuchermiene)
│   └── rooms/                 Ein Builder pro Raum inkl. Interaktionen (annex.ts: Anbau Ost + Empfangslounge)
└── ui/
    ├── HUD.ts                 Firmenkarte, Uhr, Ziel, Fadenkreuz, Prompt, Toasts
    ├── InfoPanel.ts           Untersuchungs-Panel mit Lernhinweis
    ├── Menus.ts               Start, Pause, Einstellungen, Steuerung, Bestätigung
    ├── dom.ts                 DOM-Helfer h(), Icons
    ├── styles.css             Design-System (dunkel, blaue Akzente)
    ├── os/                    NexOS: ComputerOS (Fenster-Manager), apps, terminal, os.css
    ├── netlab/                Netzwerk-Labor (Editor, Gerätekonfiguration, Verbindungstest, Übungen)
    ├── server/                Server-Manager (10 Module, Aufgabenleiste, Linux-Terminal)
    ├── manage/staffViews.ts   Firmenmenü: Team, Bewerbermarkt, Preisgestaltung, Kredite, GuV
    ├── manage/wholesaleView.ts Firmenmenü: Großhandel (Sofort lieferbar, Katalog, Offene Lieferungen, Warenkorb)
    ├── tickets/               Ticket-Board (Liste + Detail) für Firmenmenü und NexOS
    ├── pcbuild/               Montage-Fenster (PcBuilder: 3D-Vorschau + Schritte), help.ts (3 Hilfestufen)
    ├── underground/           „Schattenmarkt“ am Kellerrechner (UndergroundUI, hackGame, underground.css)
    └── manage/                Firmenmenü (Tab): ManageMenu (Rahmen, Live-Update), views (10 Bereiche),
                               charts (SVG-Linien-/Balkendiagramme), manage.css
├── net/
│   ├── hybrid.ts              Hybridbetrieb: Weiterleitung von Systemaufrufen (Vorhersage + Korrektur),
│   │                          Aufzeichnen/Nachspielen von Zufall und Zeit, Store-Aktionen umhüllen
│   └── client.ts              Client-Modus der Oberfläche: Verbindung zum Spielkern, Spiegel, Abgleich
core/                          Spielkern (Node): server.ts, api.ts (Funktionsregister), clock.ts, storage.ts,
                               sync.ts, ws.ts – siehe ARCHITEKTUR_GODOT.md
godot/                         Godot-4-Projekt (3D-Welt, Client des Kerns): scenes/world.tscn (Welt),
                               scenes/prototype.tscn (SSD-Beispiel), scripts/world/ (Baukasten, Weltbau, Testfigur)
shared/schemas/                JSON-Schemas: Protokoll Kern ↔ Clients, Spielstand-Datei
shared/data/world.json         Weltdaten für Godot (Export, siehe „Godot-Welt“)
tests/                         Logiktests (*.test.ts), npm test
vite.test.config.ts            Test-Build: bündelt tests/ für den Node-Test-Runner
vite.hybrid-plugin.ts          Vite-Plugin: Systemmodule für Oberfläche/Welt über Stellvertreter (wrapExport)
```

## Tests

`npm test` bündelt alle `tests/*.test.ts` mit Vite (SSR-Build nach `.test-dist/`, Aliasse wie im Spiel) und führt
sie mit dem eingebauten Test-Runner von Node aus (`node --test`) – ohne zusätzliche Pakete. Die Tests arbeiten
direkt mit `gameStore` und den Systemfunktionen; die Store-Kette aus `Game.start` läuft dort nicht, deshalb rufen
Tests `processWholesale()`/`processAppointments()` selbst auf und stellen die Zeit mit `advanceMinutes()` vor.
Zufall wird über einen übergebenen Zufallsgenerator (`checkout(cart, rnd)`) bzw. Seeds gesteuert.
`tests/core.test.ts` baut vorher den Spielkern (`.core-dist/server.js`) und startet ihn als eigenen Prozess
(eigener Datenordner, Ports 47898/47899); `tests/support/jsonSchema.ts` prüft Nachrichten gegen `shared/schemas/`.
Neue Testdatei: `tests/<name>.test.ts` anlegen – sie wird automatisch gefunden.

## Architekturprinzipien

- **Zustand** in `gameStore` (Zustand vanilla). Alles, was gespeichert wird, steht in `PersistedState`;
  `snapshot()`/`hydrate()` sind die einzigen Wege zum/vom Speicherstand.
- **Entkopplung über den Event-Bus:** Weltobjekte öffnen UI ausschließlich per
  `bus.emit('ui:open-info' | 'ui:open-computer')`, sie kennen die UI-Klassen nicht.
- **Spielmodi** (`boot`, `menu`, `playing`, `paused`, `computer`, `panel`) steuert nur `Game.ts`.
- **Welt-Builder** erhalten einen `WorldContext` (Szene, Kollision, Interaktion, Materialien, Updater).
- **Keine externen Assets:** Modelle aus Three.js-Grundkörpern, Texturen per Canvas.
  GLTF/GLB-Modelle können später über `GLTFLoader` die prozeduralen Props ersetzen.

## Spielkern und Client-Modus (Godot-Migration)

Seit Phase 3 laufen dieselben Systeme auch im **Spielkern** (`npm run core`). Godot und die Oberfläche
(`http://localhost:5173/?core=47811#token=…`, der Kern gibt den Link aus) sind dessen Clients. Ohne `?core=` ist
die Web-Version unverändert (Browser-Speicher, eigene Simulation). Damit neue Funktionen in beiden Welten
funktionieren:

- **Neue exportierte Systemfunktionen** sind automatisch im Kern aufrufbar (`<Pfad>.<Name>`, z. B.
  `repair/devices.performRepair`). Ausgenommen sind `process…`/`checkMissions`/`checkAchievements`/`checkSchedule`
  (laufen nur im Kern-Takt) und Klassen. Sperrliste der Store-Aktionen: `STORE_ACTION_DENY` in `src/net/hybrid.ts`.
- **Einfache Argumente:** Funktionen, die die Oberfläche aufruft, sollen IDs und einfache Daten (JSON) erhalten. Ein
  Funktionsargument (z. B. `updateLab(fn)` direkt aus der Oberfläche) funktioniert zwar, wird aber als
  `core.applyState` (ganzer Teilbereich) übertragen – für neue Funktionen lieber eine Systemfunktion schreiben.
- **Zufall nie beim Laden merken:** `const rnd = Math.random` ist verboten, `const rnd = () => Math.random()` bzw.
  `rnd = Math.random` als Standardparameter sind erlaubt. Der Kern spielt die Zufallszahlen der Oberfläche nach;
  ein Test (`tests/core-api.test.ts`) prüft das.
- **Zeit:** `Date.now()` ist während eines weitergeleiteten Aufrufs eingefroren (gleiche IDs in Oberfläche und Kern).
- **Spielstand-Dateien:** Pausemenü/Startbildschirm → „Spielstand exportieren/importieren“ (`SaveGame` Version 1).
  Der Kern übernimmt Version 1 und 2 (`convertSave`), per Datei in `%APPDATA%\ITCompanySimulator\saves\import\`
  (beim Start), per `POST /save/import` (Token) oder aus der Oberfläche im Client-Modus.

## Konventionen

- Einheiten in Metern, Y nach oben. Grundriss siehe `world/layout.ts`.
- Props: Ursprung = Bodenmitte, **Vorder-/Benutzerseite zeigt nach lokal +Z**.
  Drehung `rotY`: lokal +Z → Welt (sin θ, 0, cos θ). Beispiele: 0 → Norden (+Z), π → Süden,
  π/2 → Osten (+X), −π/2 → Westen.
- `place(obj, parent, x, z, rotY, { w, d, collision })` legt automatisch einen Kollider an
  (90°-Drehungen werden berücksichtigt).
- Texte, UI und Kommentare auf Deutsch; Code-Bezeichner auf Englisch.
- **Oberflächen neu zeichnen nur mit `keepScroll(container, () => { clear(container); … })`** (`ui/dom.ts`).
  Die Ansichten werden bei Spielaktualisierungen komplett neu aufgebaut; dabei entstehen auch verschachtelte
  Scrollbereiche (Listen, Detailansichten, Seitenleisten) neu und würden bei 0 beginnen. `keepScroll` überträgt
  die Positionen auf die neuen Elemente an derselben Stelle der Struktur (Tag + erste Klasse + Index). Soll ein
  Bereich bei einem bewussten Wechsel oben beginnen, bekommt er `data-scroll-key` (z. B. `detail-<Ticket-ID>`,
  Reiter/Gerät im Netzwerk-Labor). Bereichswechsel im Firmenmenü (`go()`) und Modulwechsel im Server-Manager setzen
  die Position absichtlich zurück; ein erneut geöffnetes Info-Panel mit gleichem Titel behält sie.

## Neues interaktives Objekt hinzufügen

```ts
const obj = myProp(mats);
place(obj, scene, x, z, rotY, { w: 0.5, d: 0.5, collision });
interaction.register({
  id: 'eindeutige-id',
  object: obj,
  name: 'Anzeigename',
  prompt: 'Aktion',                 // erscheint als "[E] Aktion"
  onInteract: () => openInfo({ title: '…', sections: [ … ], learn: { topic, text } }),
});
```

## Neuer beweglicher Gegenstand

Der Gegenstand muss vor der Registrierung in der Szene hängen (Ursprung = Unterseite Mitte).

```ts
const obj = myProp(mats);
obj.position.set(x, 0.75, z);          // z. B. auf einem Tisch
scene.add(obj);
ctx.items.register({
  id: 'eindeutige-id',                 // Schlüssel im Spielstand – nie umbenennen!
  name: 'Anzeigename',
  object: obj,
  componentId: 'ram-ddr5-16',          // optional: Katalogbezug → einlagerbar und prüfbar
  hold: { size: 0.14, rotation: [0.7, -0.5, 0] },  // optional: Darstellung in der Hand
  enabled: () => drawer.isOpen,        // optional: nur greifbar, wenn …
  available: () => hasFlag('…'),       // optional: existiert erst ab …
  inspect: () => openInfo({ … }),      // Taste F
});
```

Ablageflächen: `ctx.items.addSurface(möbelGruppe)` – nur waagerechte Flächen werden genutzt.
Einrastpunkte (z. B. Prüfstand): `ctx.items.addSnapPoint(id, weltPosition, radius)`,
abfragen mit `ctx.items.itemAtSnap(id)`.

Objekte, die getragene Gegenstände annehmen (z. B. das Lager), nutzen beim Interactable
`whileHolding: (heldId) => ({ prompt, run }) | 'blocked' | undefined`.

## Leistung & Grafik

- **Statisches Batching** (`world/staticBatch.ts`, aufgerufen in `Game.start` über `World.optimizeStatic`): Neue
  Objekte brauchen nichts Besonderes. Was sich nach dem Aufbau bewegt, muss entweder ein eigenes interaktives Objekt
  sein, sich bei der Probe-Animation (Updater an vielen Spielerpositionen) bewegen oder einen Namen aus
  `DYNAMIC_NAMES` tragen. Wird ein Teil später ausgetauscht (wie die PC-Vorschau), gehört es in eine benannte Gruppe.
  Vergleich ohne Batching: `npm run dev` und `?nobatch` an die Adresse anhängen.
  Kleinteile, die viele Wände betreffen (Steckdosen, Schalter), hängen direkt an `ctx.scene` und werden so je Raum
  zusammengefasst – an einer Wand-Wurzel würden sie pro Wand eigene Draw Calls erzeugen.
- **Code-Splitting:** Große Werkzeuge werden in `Game` per `import()` geladen (`loadNetLab` usw.) und nur als Typ
  statisch importiert. Ein statischer Import von anderer Stelle würde die Aufteilung aufheben.
- **Tageszeit:** `World.setTimeOfDay()` blendet die Fensteransichten (`outsideViews` in `structure.ts`) über.
- **Leistungsanzeige:** Einstellung „Leistungsanzeige“; `renderer.info` wird pro Bild in `World.render` zurückgesetzt
  (zählt alle Durchgänge: Szene, Schatten, AO-Normalen, Nachbearbeitung). Dazu Bildzeit (echte Zeit, nicht das
  begrenzte Spiel-dt) und `World.graphicsInfo` (Effekte, Schattenkarte, aktive Raumlichter, Auflösungsfaktor).

### Grafikeinstellungen

- **Einstellungen** (`state/settings.ts`): `quality` ist die Voreinstellung (`niedrig | mittel | hoch | ultra | eigene`),
  dazu die Einzeloptionen `shadowQuality`, `textureQuality`, `viewDistance`, `lighting`, `effects`, `renderScale`.
  `GRAPHICS_PRESETS` legt die Voreinstellungen fest; `graphicsPatch()` hält beides konsistent (Voreinstellung setzt
  alles, Einzeloption → `eigene` bzw. die passende Voreinstellung); `normalizeSettings()` übernimmt ältere Stände
  (`quality` + `shadows`) und fängt ungültige Werte ab – beim Laden immer darüber gehen. `recommendedPreset()`
  wählt beim ersten Start nach der GPU (`World.gpuName`).
- **Umsetzung:** `graphicsProfile()` (`world/graphicsProfile.ts`, ohne Three.js, getestet) bildet die Einstellungen
  auf technische Werte ab; `World.applySettings()` → `applyProfile()` setzt sie um. Neue Option: Feld in `Settings`,
  Wert in allen `GRAPHICS_PRESETS`, Abbildung in `graphicsProfile`, Umsetzung in `applyProfile`, Auswahl in
  `settingsView` (`ui/Menus.ts`), Test in `tests/graphics.test.ts`.
- **Nachbearbeitung** (`World.ensureComposer`): nur bei Effekte ≥ Mittel. RenderPass in ein HalfFloat-Ziel mit MSAA,
  optional `GTAOPass` (Hoch: halbe Auflösung über umgebogenes `setSize`, Ultra: voll), `UnrealBloomPass` (Schwelle
  ≈ 0,95 – nur HDR-helle Flächen leuchten), `OutputPass` (Tone-Mapping + sRGB). Der getragene Gegenstand wird danach
  direkt auf den Bildschirm gezeichnet. Der Composer wird bei Auflösungs-/Effektwechsel neu erzeugt.
  Damit etwas leuchtet, braucht es Werte > 1: `hdr(farbe, faktor)` in `materials.ts` (LED-Panels, Notausgang) bzw.
  `emissiveIntensity` ≥ 2 (LEDs). Bildschirme (`screenMaterial`, Liste `screenMaterials`) werden mit Composer um
  Faktor 1,55 angehoben, weil das Tone-Mapping dann auch sie erfasst.
- **AO-Durchgang:** GTAO zeichnet die Szene ein zweites Mal (Normalen). Ausgelassen werden transparente und
  unbeleuchtete Meshes, Lüfter und alle nicht zusammengefassten Teile mit Radius < 0,3 m.
- **Licht:** Umgebungsreflexion (`environmentIntensity` ≈ 0,16) bewusst schwach, sonst wird das Bild flach.
  Raumlichter sind PointLights aus `roomLights()`/Flur; „Einfach“ blendet sie aus (Keller ausgenommen, Hemisphäre
  ×2,1 als Ausgleich). Lichtanzahl-Wechsel kompilieren alle Shader neu – nur bei Einstellungsänderungen.
- **Schatten:** Die Schattenkamera folgt dem Spieler (`followShadow`, auf ein Vielfaches der Texelgröße gerastert)
  und wird nur alle `shadow.interval` Sekunden neu gezeichnet. Bündige Flächen vermeiden (Z-Fighting), z. B. Zargen
  sind 4 mm in die Öffnung gezogen.

### Texturen und Detailkarten

- Oberflächen über `surfaceTexture(w, h, draw)` anlegen: Die Zeichenfunktion arbeitet in logischen Pixeln, die
  Canvas wird je Texturqualität skaliert (×0,5 / ×1 / ×2) und bei Wechsel neu gezeichnet. Pixeloperationen nur über
  die Helfer (`noise`, `mottle`, `scratches`), die die echte Canvasgröße verwenden. Kopien mit eigener Wiederholung
  immer über `repeatTexture()` (sonst werden sie bei Qualitätswechseln nicht mitgeführt).
- `registerDetail(material, { normal, rough: [min, max], roughBright })` leitet ab Texturqualität „Hoch“ eine
  Normalkarte (je Quelltextur einmal, Stärke über `normalScale`) und eine Rauheitskarte (je Verhältnis min/max)
  ab. Die Berechnung läuft nach dem Aufbau in Portionen ≤ 12 ms (`queueDetail`). Auf schmalen, langen Flächen keine
  stark gerichteten Texturen (Bürstmuster) verwenden – Box-UVs sind 0..1 je Fläche.
- Wände nutzen `boxGeoUV()` (UVs in Metern, 1 Wiederholung je 1,2 m) – nur für die Putzmaterialien `wall*`.

### Animationen und Hardware-Bauteile

- **Lüfter:** `caseFan()` / `fanRotor()` (`props/parts.ts`) – die Flügel sind ein zusammengefasstes Mesh, das über
  `addSpinner()` (`world/animation.ts`) dreht (Name `fan` → vom Batching ausgenommen; `speed` 0 = stehend und
  batchbar). Gedreht wird nur in Spielernähe; Vorschau-Modelle außerhalb der Weltszene drehen immer.
- **LEDs:** blinkende Materialien `ledBlinkA…E` und `rgbGlow` werden in `World.update` zentral animiert – Meshes
  bleiben statisch und batchbar. Fronttexturen (Switch, Server, Patchpanel) sind 2048 px breit; die LED-Würfel
  sitzen auf den in der Textur gezeichneten LED-Fenstern (Positionen aus den Pixelkoordinaten berechnet).
- **Bildschirme:** `screens.ts` – Arten in `ANIMATED` werden ≈ 2× pro Sekunde neu gezeichnet (`updateScreens`), alle
  Monitore derselben Art teilen sich die Textur.
- **Personen:** siehe „Figuren und Charakteranpassung“ (`createCharacter`, `ch.anim`).
- **Hervorhebung:** `InteractionSystem` zeichnet pulsierende Eckwinkel um das Ziel (ohne Tiefentest).

## Sound

Überall per `sound('name')` aus `core/events.ts` auslösen (Event-Bus → `AudioSystem`).
Neue Klänge in `AudioSystem.play()` aus den Bausteinen `blip`, `sweep`, `thud`, `noiseBurst`,
`noiseSweep` zusammensetzen und den Namen in `SoundName` ergänzen.

## Zeitgesteuerte Ereignisse

In `systems/schedule/schedule.ts` einen Eintrag `{ flag, day, minute, run }` ergänzen.
Er wird genau einmal ausgelöst, sobald die Spielzeit den Zeitpunkt erreicht.

## PC-Building erweitern

- Neue Bauteile in `data/hardware.ts` mit Kompatibilitätsfeldern anlegen (socket, ramType, formFactor,
  supportsForm, maxGpuLength, maxCoolerHeight, coolerSockets, coolerCapacity, height, length, watts, tdp, igpu …).
  `shop: true` macht sie im Großhandel kaufbar. IDs nie umbenennen (Spielstände!).
- Regeln stehen ausschließlich in `systems/pcbuild/rules.ts` (`canInstall`, `canRemove`, `runPost`,
  `osRequirements`, `runStressTest`). Jede Fehlermeldung sollte ein `learn` mit dem Hintergrund liefern.
- Das 3D-Modell erzeugt `world/props/pcModel.ts` aus dem Bau-Zustand (Welt und Vorschau nutzen dieselbe Funktion).

## Netzwerk-Labor erweitern

- **Neue Übung:** In `systems/network/exercises.ts` ein `LabTask` in `EXERCISES` anlegen. Die Ausgangstopologie baut
  der `Builder` (`add`, `link`); Geräte daraus sind gesperrt (nicht löschbar). Ziele sind Verbindungstests
  `{ from, to, type, expect }` – `to` kann IP, Gerätename (direkt) oder DNS-Name (über DNS) sein; `expect: false`
  formuliert Sperrziele. Vor dem Einchecken prüfen: Ausgangszustand ungelöst, Musterlösung gelöst.
- **Neues Kundenprojekt:** `LabTask` in `PROJECTS` plus Szenario mit `kind: 'lab'` und `labTask` in
  `systems/tickets/scenarios.ts`.
- **Simulation:** Alle Regeln stehen in `sim.ts`. Jede Fehlersituation liefert einen `Failure` mit Text und `learn`.

## Personal & Wirtschaft erweitern

- **Rollen, Eigenschaften, Weiterbildungen, Gehaltsrahmen** stehen in `data/staff.ts` (`marketSalary()` bestimmt das
  Vergleichsgehalt für die Zufriedenheit).
- **Delegierbare Tickettypen** und die Formeln für Dauer/Erfolg: `DELEGABLE`, `relevantSkill()`, `estimate()` in
  `systems/staff/staff.ts`. `processStaff()` läuft in der Store-Kette nach `processTickets()` (mit Reentrancy-Schutz)
  und holt übersprungene Tage einzeln nach (Meldungen nur für den letzten Tag).
- **Monatsbuchungen** entstehen nur in `closeMonth()` (`systems/economy/finance.ts`) – inkl. Ausbau-Miete/Wartung
  (`expansionMonthly`) und Keller (`undergroundMonthly`) – und tragen das Datum des letzten
  Monatstags (`addTransaction(…, bookDay)`); der Bericht wird zusätzlich in `economy.reports` gespeichert, weil die
  Buchungsliste auf 400 Einträge begrenzt ist.
- Der 3D-Büroaufbau synchronisiert die sitzenden Mitarbeiter über `gameStore.subscribe` (`world/rooms/office.ts`,
  Figur aus `world/characters/`, Tätigkeit aus `employeeActivity()`).

## Figuren und Charakteranpassung

- **Daten (rein, getestet):** `data/characters.ts` – `CharacterLook` (Statur, Körperform, Alter, Größe, Haut, Gesicht,
  Augen, Frisur/Bart, Oberteil + Zweitfarbe + Logo, Hose, Schuhe, Brille, Kopfbedeckung, Kopfhörer, Extra),
  Auswahllisten/`LABELS`, `npcLook(rolle, seed)` (reproduzierbare Rollen-Outfits), `employeeLook()`,
  `visitorRole()`, `figureForName()` (Vornamenliste `FEMININE_NAMES`), `normalizeLook()` (immer beim Laden/Prüfen),
  `UNLOCKS`/`lockedReason()` (Business-Kleidung nach Unternehmensstufe).
- **Modell:** `createCharacter(look, seed)` (`world/characters/build.ts`). Ursprung zwischen den Füßen, Blick lokal
  −Z, Wurzel heißt `person` (vom Batching ausgenommen). Je Körperteil, das sich bewegt, ein zusammengeführtes Mesh
  aus Grundkörpern mit Vertex-Farben (12 Meshes, gemeinsames `CHARACTER_MATERIAL`); nur das Gesicht ist eine
  Kugelschale mit Canvas-Textur (`face.ts`, Material-Cache je Gesicht/Ausdruck/Lidschlag/Mund). Neue Kleidung:
  Wert im Typ + Liste + `LABELS`, Geometrie im passenden `build…`-Teil (Rumpf, Arme, Becken, Beine, Kopf).
  Freigeben mit `disposeCharacter()` (löscht nur eigene Geometrien; angehängte Geräte vorher entfernen).
  Gegenstände: `phoneProp`, `cupProp`, `boxProp`.
- **Animation:** `ch.anim.set(grundbewegung, aktion, { seat })` (stehen/gehen/rennen/sitzen + Oberkörper-Aktion),
  `play(aktion, sek, { expression, done })` für Einmal-Gesten, `expression`, `talking`, `lookYaw`/`lookPitch`,
  `speed`; jeden Frame `ch.anim.update(dt)` im Updater des Raums (fern vom Spieler auslassen). Posen sind reine
  Funktionen in `poses.ts` (`computePose`, Maße `DIMS`, Sitzhöhen `SEAT`) – Vorzeichen siehe Dateikopf; neue Aktion:
  `UpperAction` + Fall in `applyUpper()` + Test. Wechsel werden 0,28 s überblendet.
- **Verwendung:** Büro (`office.ts`), Besucher (`visitors.ts`, Knoten `sofa` für den Wartebereich, Gerät hängt an
  `ch.spine` und folgt beim Abstellen), Kundenstandorte (`sites.ts`, Figur je Besuch nach Kunde),
  Passanten (`rooms/street.ts`, Anzahl `graphicsProfile().npc.pedestrians` nach Sichtweite, Kollider nur am
  Parkplatz, gezeichnet nur im Eingangsbereich).
- **Spieler-Avatar:** `avatar` im Spielstand, ändern nur über `setAvatar(look)` (liefert Fehlermeldung bei gesperrter
  Option). Editor `ui/avatar/AvatarEditor.ts` (eigener kleiner Renderer, per `import()` aus dem Pausemenü geladen,
  räumt sich beim Schließen bzw. wenn er nicht mehr im DOM hängt auf). Debug: `__game.openAvatar()`.
- **Spiel-Ego-Ansicht:** Der Spieler bleibt First-Person; sein Avatar ist im Editor sichtbar (sichtbare Hände in der
  Ego-Ansicht und die Godot-Seite sind noch offen).

## Sicherheit erweitern

- **Audit-Prüfpunkt:** in `audit()` (`systems/server/security.ts`) ein `AuditCheck` mit Gewicht ergänzen.
- **Übung/Projekt:** in `secTasks.ts`; mehrstufige Projekte erhalten `stages` (Ziel-Indizes + Anteil `pay`). Der
  Server-Manager rechnet abgeschlossene Phasen über `payStage()` als Abschlag ab, `previewInvoice()` zieht sie ab.
- **Vorfallart der eigenen Firma:** `IncidentKind` erweitern, Entstehung in `maybeSpawn()`, Eskalation in
  `escalate()`, Personalreaktion in `staffResolve()`, Lösungsbedingung in `incidentResolved()`. Buchungen innerhalb
  von `updateSrv` nur über die `effects`-Liste (keine verschachtelten Store-Updates).

## Serververwaltung erweitern

- **Neue Übung:** In `systems/server/tasks.ts` ein `ServerTask` in `SERVER_EXERCISES` anlegen: `build(company)`
  liefert die Ausgangsumgebung (meist `baseEnv()` plus eingebauter Fehler), `goals` prüfen direkt den Zustand
  (`check(env)`), `focus` wählt das Startmodul. Vor dem Einchecken: Ausgangszustand ungelöst, Musterlösung gelöst.
- **Neuer Kundenauftrag:** `ServerTask` in `SERVER_PROJECTS` plus Szenario mit `kind: 'server'` und `srvTask` in
  `systems/tickets/scenarios.ts`.
- **Regeln** gehören in `logic.ts` (rein, ohne Oberfläche); Alarme entstehen ausschließlich in `alerts()` aus dem
  Zustand. Neue Linux-Befehle in `runLinux()` (`linux.ts`) – Systemänderungen immer mit root-Prüfung.
- Der Spielstand speichert `srv` (eigene Umgebung, Übungsstände, erledigte Übungen, laufender Auftrag). Der
  Server-Manager ändert Umgebungen nur über `mutate()` (Kopie bearbeiten → speichern → Ziele prüfen).
- Testen: `__game.openServer('exercise' | 'own' | 'project')` im Entwicklungsmodus.

## Neuer Auftragstyp (Szenario)

In `systems/tickets/scenarios.ts` ein Objekt in `SCENARIOS` ergänzen:

- `kind`: `'remote'` (Fernwartung), `'repair'` (Kundengerät am Montageplatz) oder `'build'` (PC-Auftrag)
- Fernwartung: `setupRemote(customer, rnd)` liefert den fehlerhaften Ausgangszustand,
  `isSolved(state)` prüft die Lösung (wird nach jedem Befehl ausgewertet). Neue Befehle in `remoteShell.ts`.
- Reparatur: `device(rnd)` liefert Bauteile und Defekte (`defects: { ram1: true }`); Symptome stehen in
  `runPost` bzw. `runStressTest` (`systems/pcbuild/rules.ts`).
- PC-Auftrag: `requirements` (RAM, SSD, Grafik, Mindestnote).
- Immer: `causes` + `correctCause` (Dokumentation), drei `hints` und ein `learn`-Text.
- `weight` > 0 nimmt die Vorlage in den Zufallsgenerator auf, `minLevel` begrenzt sie auf höhere Unternehmensstufen.

## Firmenmenü erweitern

Ein Bereich ist eine Funktion `(ctx: ViewCtx) => HTMLElement` in `ui/manage/views.ts`, eingetragen in
`VIEWS` und in `NAV` (`ManageMenu.ts`). `ctx.s` ist der aktuelle Zustand; Aktionen, die die Welt betreffen
(z. B. Lager-Entnahme), laufen über `ViewCtx` zurück an `Game`. Soll ein Bereich live aktualisiert werden,
die ID in `LIVE` aufnehmen und relevante Werte in `liveKey()` berücksichtigen.

Diagramme: `lineChart(points, opts)` und `groupedBars(groups, series, opts)` aus `ui/manage/charts.ts`.
Neue Reihenfarben vorher mit dem Palette-Validator gegen die Oberfläche `#0f151e` prüfen.

## Großhandel erweitern

- **Neuer Katalogartikel:** Eintrag in `HARDWARE` (`data/hardware.ts`) mit `shop: true`; optional `leadDays` (1–5),
  sonst gilt `DEFAULT_LEAD` der Bauteilart (`systems/wholesale/wholesale.ts`). PC-Bauteile brauchen die
  Kompatibilitätsfelder (siehe „PC-Building erweitern“). Arten `network`, `server`, `accessory` sind reine
  Lagerartikel. IDs nie umbenennen (Spielstände, offene Bestellungen).
- **Kategorien** für Filter und Anzeige: `CATEGORIES` (Zuordnung über die Bauteilart).
- **Sortiment, Preise, Versand:** `generateOffers(day)` (reproduzierbar je Tag), `REFRESH_DAYS`, `OFFER_COUNT`,
  `SHIPPING`. Bestellen nur über `checkout(cart)` – bucht über `addTransaction` und legt Sofortware per
  `addInventory` ins Lager; Katalogware wird als `WholesaleOrder` im Spielstand (`wholesale.orders`) geführt.
- **Lieferzeiten:** Beim Bestellen würfelt `rollDelivery(now, hw, rnd)` je Katalogposition einen eigenen
  Liefertermin: Tage aus `leadRange(hw)` (typische Lieferzeit −1 … +2, begrenzt auf 1–5 Tage), Uhrzeit im
  `DELIVERY_WINDOW` (08:00–16:00, 15-Minuten-Raster). Das Ergebnis steht fest in `line.eta` und wird nie neu
  berechnet (auch nicht beim Laden). Ältere Bestellungen behalten ihr bisheriges `eta`.
- **Lieferungen:** `processWholesale()` läuft in der Store-Kette (Reentrancy-Schutz), übernimmt fällige Positionen
  (`eta` ≤ Spielzeit) einzeln ins Lager, setzt `deliveredAt` (schützt vor Doppellieferung), schreibt je Bestellung
  und Zustellung eine Mail in `inbox` (Store-Aktion `addMail`) und meldet die Lieferung. Zeitsprünge (Schlafen,
  Laden) holen alle fälligen Positionen nach. Unterwegs befindliche Mengen: `inTransit()` – nie in `inventory`.
- **Posteingang:** Feste Mails stehen in `data/mails.ts`, dynamische Mails in `inbox` (max. 60). Das Ziel
  „Alle Mails lesen“ bezieht sich weiterhin nur auf die festen Mails.

## Empfang: Terminkalender

- **Speicherung:** `appointments: { list, generatedUntil }` im Spielstand. `processAppointments()` (Store-Kette,
  Reentrancy-Schutz) erzeugt fehlende Tage von heute bis `HORIZON` (2) Tage voraus genau einmal und entfernt
  vergangene Tage. Beim Laden wird nichts neu gewürfelt; ältere Spielstände ohne Kalender beginnen am aktuellen Tag.
- **Erzeugung:** `generateDay(state, day)` ist reproduzierbar (Seed aus dem Spieltag). Tag 1 enthält die festen
  Einführungstermine (Lieferung 09:30 passt zum Zeitereignis in `schedule.ts`). Ab Tag 2: Kundenbesuche mit Anlass
  passend zum Kundenstatus, Vor-Ort-Termine für Wartungsverträge, Jour fixe/Mitarbeitergespräche/Berufsschule bei
  Personal, wiederkehrende externe Termine (Klimawartung, Brandschutz, Steuerberatung, Bank bei Krediten).
  Termine im Haus überschneiden sich nicht; Sonntag ist geschlossen. Neue Terminarten dort ergänzen.
- **Anzeige:** `agenda(state)` liefert heute (vergangene ausgeblendet, laufende markiert) und die nächsten Tage;
  `entriesFor()` mischt gespeicherte Termine mit offenen Großhandelslieferungen und Ticketfristen – diese werden
  nicht gespeichert, sondern immer aus `wholesale`/`tickets` abgeleitet (keine Doppelungen).

## Empfang: spontane Besucher

- **Zustand:** `visitors: { list, generatedUntil }` im Spielstand. Jeder Besuch (`Visit`) trägt seinen Status
  (`angekuendigt → wartet → empfang / wartebereich → angenommen | termin | abgewiesen | gegangen | entfallen`),
  Ankunfts- und Gehzeit (`arrivedAt`, `leaveAt`, absolute Spielminuten) und das bei Ankunft festgelegte Anliegen
  (`scenarioId` bzw. `ticketId`). Beim Laden wird nichts neu gewürfelt oder erneut ausgelöst.
- **Erzeugung:** `generateVisits(state, day)` einmal je Tag (Seed aus dem Spieltag). Anzahl über `visitRate()`
  (Reputation, Teamgröße), Ankunft 08:30–17:00, mindestens `MIN_GAP` (75 Min.) Abstand untereinander und 45 Min. zu
  geplanten Kalenderterminen; Tag 1 und Sonntage ohne Besucher, Tag 2 mindestens einer. Seltene Ereignisse:
  `special: 'grossauftrag'` (Vergütung ×1,8) bzw. `'eilfall'` (kritisch, Frist 4 Std., ×1,4).
- **Ablauf:** `processVisitors()` (Store-Kette nach `processAppointments()`, Reentrancy-Schutz): höchstens ein Besucher
  gleichzeitig; der nächste fällige klingelt erst, wenn die Tür frei ist. Geduld `PATIENCE` (Tür 30–45, Theke 40,
  Wartebereich 90 Min.), danach `gegangen` (−1 Reputation). Zeitsprünge über 3 Std. → `entfallen` ohne Strafe;
  ab 18:00 kommt niemand mehr.
- **Anbindung an bestehende Systeme:** `CONCERNS` ordnet jedem Anliegen passende Auftragsvorlagen zu; gewählt wird
  nur, was `scenarioAvailable()` (tickets.ts, auch vom Zufallsgenerator genutzt) erlaubt, sonst ein Ersatzanliegen.
  `acceptVisit()` legt über `createTicket()`/`acceptTicket()` ein normales Ticket an (bei belegter Werkstatt, Labor
  oder Server laut `startBlocked()` als offene Anfrage). „Wartungsauftrag“ nutzt `offerContract()`, „Termin
  vereinbaren“ `bookAppointment()` im Empfangskalender: Der Termin trägt `concern`/`scenarioId`, zur Terminzeit
  entsteht daraus genau ein Folgebesuch (`v-<Termin-ID>`).
- **Welt:** `world/rooms/visitors.ts` leitet die Figur nur aus dem Status ab und läuft auf festen, hindernisfreien
  Wegpunkten (Gehweg → Heckenlücke → vor der Tür → Theke/Wartebereich). Die Eingangstür ist eine `SlidingDoor` mit
  Klarglas; `door.openers` öffnet sie nur, während der Besucher hindurchgeht. Der Vorplatz ist für den Spieler durch
  Hecken (Kollision) begrenzt. Gespräch: `openVisitorDialog()` (Info-Panel mit Aktionen); am Empfangsrechner
  zusätzlich „Türsummer“ und das Besucherprotokoll. HUD-Karte „Besucher am Empfang“ über `visitorStatus()`.
- **Neues Anliegen:** Eintrag in `CONCERNS` und `CONCERN_WEIGHTS`, Typ `VisitConcern` erweitern und in
  `acceptVisit()` behandeln, falls es kein Ticket erzeugt.

## Geräteannahme und Werkstatt

- **Daten:** `devices: { list, seq }` im Spielstand. Ein `CustomerDevice` (ID `dev-<n>`) ist zugleich die ID seines
  Gegenstands im Item-System; Ort und „in der Hand“ stehen wie bei allen Gegenständen in `items`. Verknüpfung:
  `device.ticketId` ↔ `ticket.deviceId`, `device.customerId`. Status `RepairStage`: angenommen → diagnose →
  bearbeitung → (ersatzteile) → repariert → abholbereit → abgeschlossen.
- **Annahme:** Besuch mit Anliegen `reparatur` bringt ein `DeviceSpec` mit (bei Ankunft über
  `generateDeviceSpec(visitId)` festgelegt, reproduzierbar). Das Annahmeprotokoll ist ein Info-Panel mit Feldern
  (`InfoSection.fields`: `select`, `checks`, `textarea`; Werte erhalten die Aktionen). `intakeVisit()` →
  `acceptDevice()` legt Gerät und Ticket (Vorlage `device-repair`, Status „in Bearbeitung“) an; Frist = gewählter
  Fertigstellungstag 17:00, eigene Ursachenliste je Gerätetyp (`ticket.causes`/`correctCause`, ausgewertet über
  `ticketCauses()`), Gerät liegt an der Theke (`COUNTER_SPOTS`). Stimmen Vorschäden/Zubehör nicht mit dem Gerät
  überein, gibt es bei der Rückgabe eine Reklamation (15 % Kulanz, −8 Zufriedenheit).
- **Welt:** `world/rooms/devices.ts` registriert die Geräte im Item-System (`World.syncDevices()` – beim Laden vor
  `applyStates()`, während des Spiels über ein Store-Abo). Abgeschlossene Geräte werden entfernt (`loc: 'gone'`).
  Der Montageplatz hat den Einrastpunkt `montage` (`BENCH`); mit einem Gerät in der Hand stellt E es dort ab.
- **Reparatur:** Desktop-PC → `startDesktopRepair()` erzeugt einen `PcBuild` aus `parts`/`defects` (Kundenteile,
  Defekt im Slot; „Windows startet nicht“ = kein Betriebssystem, bei SSD-Fehler zusätzlich defektes Laufwerk;
  Treiberfehler = Treiber fehlen). Während der Bau offen ist, ist der Gegenstand ausgeblendet; „Gerät an Kunden
  zurückgeben“ ruft `finishDesktopRepair()`. Neue Regeln in `rules.ts`: defektes Ziel-Laufwerk bricht die
  Installation ab, `defects.cooler` lässt den Belastungstest durchfallen. Notebook/Drucker → Prüfschritte `TESTS`
  (Ergebnisse je Fehler, teils gleich, z. B. SSD vs. Windows), `setDiagnosis()`, `performRepair()`. Fehlt das
  Ersatzteil (`FAULTS[f].part`), wartet der Auftrag auf Ersatzteile, bis es im Lager ist (Großhandel).
  Falsche Diagnose: Teil verbraucht, aber nicht berechnet, Zeit verloren.
- **Abholung:** `processDevices()` (Store-Kette): reparierte Geräte am Empfang → `abholbereit`, Mail und Abholtermin
  (`bookAppointment` mit `concern: 'abholung'`, `ticketId`). Zum Termin kommt der Kunde (Besuch), `pickupVisit()` →
  `handOverDevice()`: Gerät muss am Empfang oder in der Hand sein, Ursache wird dokumentiert, Abschluss über
  `closeTicket()` (Buchung „Rechnung T-…“ im Wirtschaftssystem). Termintreue zählt ab `ticket.repairedAt`.
  Geht der Kunde ohne Gerät, gibt es einen neuen Abholtermin.
- **Neuer Fehler:** Eintrag in `FAULTS` (Typen, Kundensatz, Ersatzteil, Lohn, Dauer) und Ergebnisse in `TESTS`;
  für Desktop-PCs zusätzlich die Abbildung auf einen Defekt in `acceptDevice()`/`startDesktopRepair()`.

## Geheimer Keller (Phase 14)

Rein fiktive Spielmechanik: Währung NexCoin (NXC), Händler, Ziel-Wallets, Firewalls und Rätsel existieren nur im
Spiel. Es gibt keine Anbindung an echte Netze, Börsen, Wallets oder Kryptowährungen – und das soll so bleiben.

- **Daten:** `data/underground.ts` (Preise, Grundriss `CELLAR`, Warenvorlagen, Spezialhardware, Ausbaustufen
  `UG_UPGRADES`, Risiko-Konstanten `HEAT`, `createUndergroundState()`). Typen in `types/domain.ts` (`Ug…`).
  Spielstand: `underground` in `PersistedState`, geändert nur über `updateUnderground(fn)`; `hydrate()` ergänzt
  fehlende Felder (ältere Spielstände: Keller nicht gekauft).
- **Freischaltung:** Kauf ab Stufe `BASEMENT.level` (10) im Firmenmenü → Firmenentwicklung (`buyBasement()`).
- **Welt (`world/rooms/basement.ts`):** Der Spieler läuft immer auf y = 0 mit 2D-Kollision, deshalb ist der Keller
  eine eigene, umschlossene Fläche außerhalb des Grundrisses (x 42–52, z 22–30, Raum `basement` in `layout.ts`).
  Die Kellertür am westlichen Flurende und die Kellertreppe versetzen den Spieler über das Event
  `player:teleport`. Alles, was sich zur Laufzeit ändert (Monitore je Stufe, Regale/Füllstand, Gegenstand auf der
  Arbeitsbank, Siegel, Alarmleuchte), hängt in Gruppen namens `staff` (vom Batching ausgenommen). Pakete sind
  Gegenstände im Item-System (ID `ugp-…`); an Arbeitsbank/Regal per `whileHolding` auspacken. Solange der Spieler
  unten ist, wird das Firmengebäude über die Layer-Maske ausgeblendet (Draw Calls), Lichter bleiben unverändert.
  Licht: `World` dimmt im Keller Sonne und Umgebungslicht (`applyAmbient`); der Keller hat genau drei eigene
  Lichtquellen (Treppenschacht warm, Neon violett, LED-Leiste Arbeitsbank) – jede PointLight kostet in allen
  Shadern, daher keine weiteren. Bildschirme, Neon-Schriftzug und LED-Leisten sind unbeleuchtete Materialien,
  ihre Texturen werden per Canvas erzeugt (`screenArt`, `neonSignTexture`, `concreteTexture`).
  Aufteilung: Ostwand Rechnerplatz + Serverrack, Nordwand Arbeitsbank + Tresor (öffnet das Wallet), Südwand Regale.
- **Oberfläche:** `ui/underground/UndergroundUI.ts` (Modus `underground`, Event `ui:open-underground` mit `tab`:
  market · orders · storage · bench · wallet · hack · upgrades · log), per `import()` in `Game` nachgeladen.
  Zeichnet nur bei Änderung von `underground`, Kapital, Tag, Inventar neu; während eines Zugriffs zeichnet
  `hackGame.ts` selbst.
- **Geld:** Jede Wallet-/Geldbewegung über `bookLedger()` ins Kellerprotokoll (`underground.ledger`, Wallet-Stand je
  Eintrag, Summen in `totals`). Bewegungen des Firmenkapitals zusätzlich per `addTransaction(…, 'underground')`
  (Kategorie „Keller“). Legale Gebrauchtverkäufe über die Firma buchen als `income`. Laufende Kosten:
  `undergroundMonthly()` (Fixkosten/Monatsabschluss) und `undergroundPower()` (Strom).
- **Ablauf:** `processUnderground()` in der Store-Kette: je neuem Tag `dailyRisk()` (übersprungene Tage einzeln),
  Tagessortiment (`generateOffers`, reproduzierbar je Tag) und Ziele (`generateTargets`), danach fällige
  Lieferungen → Pakete am Treppenfuß (`PARCEL_SPOTS`). Während der Schließung stellt der Kurier nicht zu.
- **Arbeitsbank:** Desktop-Bauteile sind echte IDs aus `HARDWARE`; ausgebaute Teile werden eigene Lagergegenstände
  (`kind: 'component'`) und lassen sich ins Firmenlager übernehmen (`transferToFirm`, nur unauffällige, intakte
  Teile) bzw. von dort holen (`takeFromFirm`). Kompatibilität: `fitProblem()` (Sockel, Speichertyp, Reihenfolge).
  Neue Mängel: `UG_DEFECTS` + Fall in `fixDefect()`.
- **Minispiel:** `planHack()` erzeugt Stufen (`firewall` → `sequence`/`timing` abwechselnd → `cipher`); neue
  Rätselart = neuer `HackStage`-Typ + Generator in `hacking.ts` + Darstellung in `hackGame.ts`. Ergebnis immer über
  `resolveHack()` (Beute, Druck, Protokoll). Sicherheitsstufe der Ziele begrenzt `maxSecurity()` (Rechnerstufe).
- **Risiko:** Zuwachs über `addHeat()` (steigt mit Aktivität `risk.activity`, sinkt mit Abschirmung); Ermittlung ab
  `HEAT.investigationFrom`, Razzia am Ende einer Ermittlung ab `HEAT.raidFrom` (`performRaid()`: Beschlagnahme
  heißer Ware, Teil des Wallets, Geldstrafe, Schließung `closedUntil`, Reputation). Neue Zufallsereignisse in
  `dailyRisk()`.
- **Neuer Ausbau:** `UgUpgradeId` + Eintrag in `UG_UPGRADES`, Wirkung als Getter in `model.ts`, Darstellung in
  `basement.ts` (`sync()`-Schlüssel enthält `upgrades`).
- Testen: `tests/underground.test.ts`; im Entwicklungsmodus `__game.openUnderground('market')`.

## Unternehmensausbau (Phase 13A)

- **Daten:** `data/expansion.ts` – `EXPANSIONS` (Anbau Ost als Grundlage, sechs Räume, Empfangslounge) mit
  Voraussetzungen (Stufe, Reputation, Vorgänger), Umbaukosten, Miete, Wartung, Strom, Raumgrenzen und Stellplätzen;
  `FURNITURE` (Preis, Strom, Wartung je Stück). Zustand `expansion` im Spielstand (Räume, Einrichtung mit Stellplatz
  oder Lieferplatz, `activeBench`, `parked`). Ältere Spielstände starten ohne Ausbau.
- **Logik:** `systems/company/expansion.ts` – `leaseRoom()`, `buyFurniture()` (Kiste in den Anbauflur, `CRATE_SPOTS`),
  `installFurniture()`. Die bestehenden Systeme fragen nur Kapazitäten ab: `seatIds()`/`extraDesks()` (Personal,
  `maxStaff`), `storageCapacity()` (Großhandel-Checkout inkl. Ware unterwegs), `contractBonus()`
  (`contractCapacity`), `trainingMods()` (Weiterbildung), `projectFactor()` (`createTicket`), `lounge()`
  (Besucher: Geduld ×1,5, Besuchsrate). Kosten laufen über `expansionMonthly()` (in `monthlyFixedRows`) und
  `expansionPower()` (in `dailyPower`) – keine eigene Buchhaltung.
- **Zwei Montageplätze:** Die PC-Montage arbeitet weiter nur mit `pcBuild`. Der Bau des anderen Platzes liegt in
  `expansion.parked`; `useBench('main' | 'ext')` tauscht beide. `ensureFreeBench()` (Reparaturannahme) und
  `hasFreeBench()` (`startBlocked`) berücksichtigen den zweiten Platz; Kundengeräte erkennen beide Einrastpunkte
  (`BENCH`, `BENCH2`, `benchOf()`).
- **Welt:** `world/rooms/annex.ts` baut den Anbau (x 24–36) beim Weltaufbau – Rohbau und jeder Raum als eigene Gruppe
  und Batching-Wurzel (`World.optimizeStatic`). `World.finishBuild()` (nach dem Batching) schaltet Sichtbarkeit,
  Türschlösser, Stellplätze, Möbel und Kisten nach dem Spielstand. Türen am Ende des Flurs, im Serverraum und in der
  Werkstatt (nur Öffnungen in den bestehenden Wänden) bleiben verriegelt, bis angemietet ist. Weil es kein Occlusion
  Culling gibt, wird der Anbau nur gezeichnet, wenn der Spieler östlich von x = 21,5 ist (vorher nicht sichtbar).
  Stellplätze sind Interaktionsziele: mit passender Kiste in der Hand → „hier aufstellen“.
- **Großkunden:** `CustomerDef.minLevel`/`large`; `customerAvailable()` filtert Zufallsanfragen, Besucher und Termine.
  Großkunden zahlen ×1,5. Neue Kunden nur hinten anfügen (Index bestimmt das Kundennetz).
- **Neuer Raum:** Eintrag in `EXPANSIONS` + Raum in `layout.ts` (`ROOMS`) + Bau in `annex.ts`; neue Einrichtung in
  `FURNITURE`, `FOOT` und `buildFurniture()`.

## Außendienst (Phase 13B)

- **Daten:** `data/fleet.ts` – `VEHICLES` (Preis, Monatskosten, €/km, Stauraum, Fahrzeitfaktor, Maße), `TOOLS`,
  `COMPANY_PARKING`, `SITES` (Kunde → Gebäudetyp, Entfernung), `SITE_ORIGIN`, `sitePose()`. Werkzeuge
  (`tool-*`) und `net-patch` sind normale Großhandelsartikel in `data/hardware.ts`.
- **Zustand:** `fleet` (Fahrzeuge mit Ladung, Standort, Pose, km) und `field` (`at`: 'office' oder Kunden-ID,
  `vehicleId`). Ältere Spielstände starten ohne Fuhrpark.
- **Aufträge:** Ticketart `onsite` mit `ticket.onsite` (`OnsiteJob`: Station, System, Werkzeug, Material,
  Zeitaufwand, Prüfschritte, Protokoll, Bericht). Acht Vorlagen `os-*` in `scenarios.ts` (Feld `onsite` erzeugt den
  Einsatz). `scenarioAvailable()` verlangt ein Fahrzeug; Gerätefehler bekommen die Ursachenliste aus `FAULTS`.
- **Logik:** `systems/field/fieldservice.ts` – `buyVehicle`, `loadItem`/`unloadItem` (nur am Firmenparkplatz,
  Firmenlager ↔ Fahrzeug), `missingFor`, `tripInfo`/`travel` (Spielzeit + Kosten je km, Ankunft startet die
  Arbeitszeit), `startWork` (lädt das Kundensystem als `lab.project` bzw. `srv.project` – gelöst wird wie bisher in
  NetLab/ServerConsole über `markSolved`), `runOnsiteTest`/`setOnsiteDiagnosis`/`performOnsiteRepair` (Prüfschritte
  `TESTS`, Teile aus dem Fahrzeug), `submitReport` (Material verbrauchen, Bericht, `closeTicket` → Buchung, Ruf,
  Zufriedenheit). `projectHere()` sperrt Außendienstprojekte in NetLab/ServerConsole außerhalb des Kunden.
  Monatskosten über `fleetMonthly()` in `monthlyFixedRows`.
- **Welt:** `world/rooms/field.ts` – Firmenparkplatz (Zugang durch die Heckenlücke am Vorplatz), Fahrzeugmodelle mit
  Kollisionsbox, Einsteigen (E) / Ladung (F). Fahrsteuerung kinematisch (`updateDrive`: W/S, A/D, Maus, M Fahrtziel,
  E aussteigen), Kollision über Kreise an Front/Mitte/Heck gegen `CollisionWorld`. `Game.loop` ruft im Fahrzeug
  `updateDrive` statt `player.update`; `PlayerController.seat()` setzt die Kamera auf den Fahrersitz.
  `world/rooms/sites.ts` – vier Standorttypen weit außerhalb (x ≥ 120), je eine Gruppe, nur der aktuelle Standort ist
  sichtbar; Stationen (Arbeitsplatz, Drucker, Netzwerkschrank, Server, Access Point) und Ansprechpartner
  (Abschlussbericht). Firmenschild zeigt den besuchten Kunden. Debug: `__game.drive(sek, tasten, einzeltaste)`.
- **Neuer Auftrag:** Vorlage mit `kind: 'onsite'` und `onsite`-Fabrik; Gerätearbeit über `deviceType`/`fault`,
  Netzwerk über `labTask` (Übung/Projekt aus `exercises.ts`), Server über `srvTask`.

## Wirtschaft

Kosten und Ausbauten stehen in `data/economy.ts`. `processEconomy()` läuft bei jeder Zustandsänderung und
rechnet alle abgeschlossenen Tage ab (`economy.lastBilledDay`). Neue Ausbauten in `UPGRADES` anlegen und ihre
Wirkung dort umsetzen, wo sie greift (Abfrage `gameStore.getState().hasUpgrade(id)`).

## Neue NexOS-App

In `ui/os/apps.ts` ein `OsApp`-Objekt anlegen (id, title, icon, width, height, render) und in
`APPS` eintragen. `render` darf eine Cleanup-Funktion zurückgeben (z. B. Store-Abo beenden).

## Neuer Terminal-Befehl

In `ui/os/terminal.ts` im Objekt `COMMANDS` ergänzen. Ausgaben über `io.print(text, cls)`,
Wartezeiten mit `await io.sleep(ms)` (liefert `false`, wenn Strg+C gedrückt wurde).

## Debugging (nur `npm run dev`)

**Cheats per URL** (`src/dev/cheat.ts`, wird nur im Entwicklungsmodus nachgeladen): `?cheat` setzt beim Spielstart
Stufe 10 und 9.999.999 €; `?cheat=max` zusätzlich Stufe 12, Reputation 100, alle Ausbauten, alle Räume des Anbaus
voll eingerichtet, zwei Fahrzeuge mit Werkzeug, 5 Stück jedes Großhandelsartikels und den voll ausgebauten Keller
(über die normalen Spielfunktionen). Eigener Cheat-Server mit getrenntem Spielstand: Startkonfiguration
`it-simulator-cheat` (Port 5184) → `http://localhost:5184/?cheat=max`.

In der Browser-Konsole steht `window.__game` bereit: `teleport(x, z, yaw)`, `store`,
`stepPlayer(sekunden, ['KeyW'])`, `updateInteraction()`, `interact()`,
`frame('KeyE')` (einen Interaktions-Frame mit Tastendruck simulieren), `items`, `render()`,
`openServer()`, `openNetLab()`, `openPcBuild()`, `openManage(bereich)`, `openUnderground(bereich)`, `setPlaying()`.
Hinweis: Module aus Testskripten nicht direkt nachimportieren, wenn Dateien seit dem Laden geändert wurden – der
Dev-Server hängt dann einen Zeitstempel an und es entstünde eine zweite Modulinstanz (z. B. ein zweiter Event-Bus).

Hinweis: In einem ausgeblendeten Tab pausiert `requestAnimationFrame`; Weltmatrizen werden dann
nicht aktualisiert. `frame()` ruft deshalb selbst `scene.updateMatrixWorld()` auf.

## Bekannte Umgebungsbesonderheit

Unter Windows mit Anwendungssteuerung blockiert das System native `.node`-Module.
`package.json` ersetzt Rollup daher per `overrides` durch `@rollup/wasm-node`.
Bei einer Rollup-Aktualisierung die Version im Override mitziehen.

## Godot-Welt (Phase 4)

- **Daten statt Szenen:** Gebäude (`src/data/building.ts`) und Stadt (`src/data/city.ts`) sind Daten; Godot baut
  daraus die Welt (`godot/scripts/world/world_builder.gd`). Nach jeder Änderung `npm run world:export` ausführen
  (schreibt `shared/data/world.json` und `godot/data/world.json`); `tests/world.test.ts` schlägt sonst fehl.
- **Grundriss ändern:** neue Wand/Öffnung in `WALLS_IN` (gleiche Werte wie der `wall(ctx, …)`-Aufruf der Web-Version);
  `passable` ergibt sich aus Unterkante 0 und „kein Glas“. Tür zu einer Ausbaufläche: `expansion: '<id>'`.
- **Stadt ändern:** Straßen in `STREETS_X`/`STREETS_Z`, Viertel in `DISTRICTS`, Kundengrundstück in
  `PLOT_PLACEMENT` (Block, Straßenseite, Position, Hausnummer). Die Bebauung wird mit festem Seed erzeugt.
- **Neuer Kunde mit Standort:** `SITES` (fleet.ts) + `PLOT_PLACEMENT` – der Test prüft Lage und Fahrstrecke (≈ 40 m/km).
- **Materialien:** Schlüssel in `WorldKit.make_material()`; Geometrie mit gleichem Schlüssel wird zu einem Mesh
  zusammengefasst (Draw Calls im Blick behalten: `npm run godot:bench`).
- **Prüfen:** `npm run godot:worldtest` (Physik, headless) und `npm run godot:bench` (Leistung, Bildschirmfotos mit
  `-- --benchmark=ORDNER`). Mit Kern: `node scripts/godot.mjs --headless -- --worldtest --core-port=… --core-token=…`
  (nutzt den echten Fuhrpark und prüft das Speichern der Parkposition).
- **Bedienbares Objekt (E):** Node in die Gruppe `interactable` aufnehmen und `interact_prompt(player) -> String`
  anbieten (optional `interact_point()`, `interact_reach()`); die Aktion selbst verteilt `world_main.gd`
  (`_on_interact`). Spielwirksame Aktionen immer als Kernaufruf (`CoreClient.call_core`), nie nur in Godot.
- **Türen:** Türtyp in den Weltdaten (`door`), Godot-Seite `door.gd`; Ausbautüren hängen an `expansion.rooms`.
- **Verkehr (Phase 6):** Spuren, Abbiegewege, Konflikte und Ampeln entstehen in `src/data/traffic.ts` aus dem
  Straßengraph – neue Straßen in `city.ts` bekommen automatisch Verkehr (danach `npm run world:export`). Die
  Simulation (`traffic.gd`) ist kinematisch; Regeln: IDM-Abstand, Einfahrt nur bei Freigabe mit Reservierung der
  Kreuzung. Neue Hindernisarten in `world_main.gd` → `_traffic_obstacles()` (Kreise mit Radius). Prüfen mit
  `--traffictest` (auch mit `--traffic=N --traffic-seed=N`). Achtung Richtungen: Fahrt nach Osten (+X) hat +Z rechts.
- **Fahrzeuge:** `vehicle.gd` liest Maße/Farbe aus `vehicles.types` der Weltdaten (Export aus `VEHICLES`);
  Position/Ausrichtung kommen aus `fleet.vehicles` des Kerns und werden beim Aussteigen mit `parkVehicle` gespeichert.
