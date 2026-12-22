# Grafik-Überarbeitung – Analyse und Implementierungsplan

_Stand: 24.11.2026 · Zweig `godot-migration` · **Phase 1 (Analyse) abgeschlossen – noch keine Codeänderung**_

> **Entscheidung 24.11.2026: Option B – Godot wird wieder die Spielwelt.** Die Abschnitte 1–5 (Analyse) gelten weiter;
> der Plan für Option A (Abschnitt 7) ist damit zurückgestellt. Maßgeblich ist jetzt **Teil B ab Abschnitt 12**:
> Portierung der Three.js-Welt nach Godot 4 mit integriertem Grafik-Upgrade.

Auftrag: moderne, realistische 3D-Welt (Beleuchtung, Gebäude, Fahrzeuge, NPCs, lebendige Umgebung), Ziel **Balanced**
bei stabilen **60 FPS**. Die Referenzbilder (Straßenzüge, Wohnsiedlung, nasse Nachtstraße, Innenraum, Straßenmöbel)
dienen nur als Stimmungs- und Qualitätsmaßstab – es werden keine Inhalte daraus übernommen.

> Hinweis zum Namen: „TECHEMPIRE“ kommt im Projekt nirgends vor. Das Projekt heißt **IT Company Simulator**
> (Spielfirma „Nexus IT Systems“). Dieser Bericht bezieht sich auf dieses Repository.

---

## 0. Kurzfassung

1. **Die ausgelieferte Spielwelt ist nicht Godot, sondern Three.js.** Seit der Integration A1–A7 (20.11.2026, siehe
   `INTEGRATION_AUSSENWELT.md`) läuft die komplette Welt – Büro, Stadt, Verkehr, Passanten, Wohnsiedlung, Einbrüche –
   im Three.js-Hauptspiel (`src/world`, ~24.500 Zeilen). Das Godot-Projekt (`godot/`, ~7.100 Zeilen GDScript) ist laut
   `MIGRATION_FORTSCHRITT.md` nur noch **Entwicklungsreferenz** und wird **nicht ausgeliefert**. Ihm fehlen Wohnsiedlung,
   Bewohner, Passanten, Einbruchssystem, Keller, Inventar und alles aus N1/W1–W7.
2. **Godot ist auf diesem PC nicht installiert** (`%USERPROFILE%\Tools\Godot` fehlt) – das Godot-Projekt lässt sich
   hier derzeit weder starten noch testen.
3. Ein Grafik-Upgrade nur im Godot-Projekt würde im Spiel **nichts verändern**. Vor jeder Umsetzung muss daher
   entschieden werden, **welche Engine** verbessert wird (Abschnitt 6). Empfehlung: **Option A – die Three.js-Welt
   gezielt verbessern**; die Anforderungen aus dem Auftrag lassen sich fast alle 1:1 übertragen (Abschnitt 7).
4. Größte Befunde in der Three.js-Welt: **Draw Calls bis ~1.900** an der Gewerbestraße (dort nur ~57–59 FPS auf einer
   RTX 5060 bei 1280×720), **39 Punktlichter im Forward-Renderer**, **Schatten nur ~30 m um die Spielfigur**,
   **Inneneinrichtung des Firmengebäudes wird von der Straße aus mitgezeichnet**, Gebäude/Fassaden flach und
   gleichförmig, kein LOD für Gebäude, Nacht zu hell und flach beleuchtet.

---

## 1. Bestandsaufnahme

### 1.1 Welche 3D-Welt läuft im Spiel?

| | Three.js-Hauptspiel (`src/world`) | Godot-Projekt (`godot/`) |
|---|---|---|
| Ausgeliefert (`ITCS.exe`) | **ja** (Edge-App-Fenster, Chromium/ANGLE → Direct3D 11) | nein (seit A1–A7) |
| Umfang | ~24.500 Zeilen TS, 75 Dateien | ~7.100 Zeilen GDScript, 24 Skripte, 2 Szenen |
| Büro/Firmengebäude innen | ja (alle Räume, Keller, Anbau) | ja (vereinfacht, 87 Möbel) |
| Stadt, Straßen, Verkehr, Ampeln | ja | ja |
| Passanten (Navigation, Ausweichen) | ja (geriggte Menschen) | **nein** |
| Wohnsiedlung, Wohnungen innen, Bewohner | ja (W3–W5) | **nein** |
| Nachtsystem, Einbruch, Wache, Kameras | ja (N1, W6) | **nein** |
| Tageszeit/Atmosphäre | ja (Übertragung aus Godot) | ja |
| Grafikmenü | ja (Einstellungen, 4 Voreinstellungen + Einzeloptionen) | ja (F10) |

### 1.2 Godot-Projekt (nur Referenz)

- **Version:** Godot **4.7.2** (laut Migrationsdoku), `config/features = ("4.7", "Forward Plus")` → Renderer **Forward+**.
- **project.godot:** MSAA 3D 2×, Occlusion Culling an, anisotrope Filterung Stufe 3 (8×), weiche Schatten Qualität 3.
- **Aufbau:** alles zur Laufzeit aus `data/world.json` gebaut (`world_builder.gd`, `world_kit.gd`), keine Modelldateien,
  prozedurale Texturen (Rauschen, Normal-/Rauheitskarten).
- **Grafik** (`atmosphere.gd`, `graphics_settings.gd`): AgX-Tonemapping, SSAO ab Mittel, SSIL/SSR ab Hoch, Glow,
  Volumennebel + MSAA 4× in Ultra, FXAA unten, TAA aus, FSR-Hochskalierung, Lichterpool 0/6/10/14, Occluder je
  Gebäude (124), Visibility Ranges für Bäume/Laternen/Schilder, Einstellungen in `user://grafik.cfg`.
- **Tests:** `--gfxtest` (22), `--worldtest` (28) u. a. – zuletzt am 19.11. grün, hier mangels Godot nicht ausführbar.
- **Fazit:** technisch sauber, aber inhaltlich ~1 Woche hinter dem Hauptspiel; Spiellogik liegt ohnehin im Kern (TS).

### 1.3 Three.js-Hauptwelt (ausgeliefert)

**Renderer** (`src/world/World.ts`)
- Three.js **0.170**, `WebGLRenderer` (WebGL 2 über ANGLE/D3D11), `antialias: true`, `powerPreference: high-performance`.
- **ACES-Filmic-Tonemapping** (Belichtung 0,95), sRGB-Ausgabe, Pixelverhältnis max. 1,5 (Ultra 2) × Renderauflösung.
- Nachbearbeitung über `EffectComposer` in **HalfFloat-HDR** mit **MSAA 4×**: **GTAO** (ab „Hoch“, halbe Auflösung,
  Kleinteile/Glas ausgenommen), **UnrealBloom** (halbe Auflösung bis „Hoch“), `OutputPass`.
- Kein TAA, kein SSR, keine Kontaktschatten, kein Volumennebel, linearer `Fog`.

**Licht und Schatten**
- Eine `DirectionalLight` (Sonne/Mond nach Tageszeit, `atmosphere.ts`), `HemisphereLight`, Umgebungs-Map per PMREM
  (innen `RoomEnvironment`, außen Himmel der Tageszeit).
- **Schatten:** `PCFSoftShadowMap`, 1 Karte (1024–4096), Bereich **±10–15 m um die Spielfigur, draußen ×2,5 (≈ ±30–37 m)**,
  Neuberechnung nur alle 0,05–0,25 s (`autoUpdate = false`). **1.172 Schattenwerfer.**
- **39 Punktlichter + 2 Spotlichter** gleichzeitig in der Szene (Raumleuchten, 6 Straßenlaternen im Pool,
  Fahrzeuglichter). Im Forward-Renderer von WebGL rechnet **jeder beleuchtete Pixel alle Lichter** durch.

**Materialien und Texturen** (`materials.ts`, `textures.ts`)
- 440 Materialien (252 `MeshStandardMaterial`, 186 `MeshBasicMaterial`, 2 `MeshPhysicalMaterial` für Lack/Glas).
- Fast alles **prozedurale Canvas-Texturen** (1.000 Zeilen), Normal-/Rauheitskarten abgeleitet ab „Hoch“.
- Externe Texturen nur **2 PBR-Sätze von Poly Haven (CC0, 1K)**: Asphalt, Betonpflaster.
- Gebäudefassaden außen mit einfarbigem Putz/Vertexfarben und gemalten bzw. aufgesetzten Fenstern.

**Modelle**
- Alles aus Grundkörpern im Code gebaut; einzige Modelldatei: `public/assets/characters/mannequin.glb`
  (Quaternius UAL, CC0, 6,7 MB, **8.012 Dreiecke**, 53 Knochen, Animationen).
- Szene gesamt: **2.983 Meshes**, 148 `InstancedMesh` (2.835 Instanzen), **~1,9 Mio. Dreiecke** im Szenengraph,
  1.258 Geometrien, 354 Texturen.
- **Gebäude:** Stadtblöcke (117 Gebäude) und 46 Siedlungshäuser als Quader mit Satteldach/Attika, Fenstern,
  Haustüren; keine Gesimse, Faschen, Balkone, Regenrinnen, Sockelzonen mit Material.
- **Fahrzeuge** (`cars/carShape.ts`, `carFleet.ts`): 10 eigene Klassen, Karosserie aus Superellipsen-Querschnitten,
  Scheinwerfer, Rückleuchten, Blinker, Kennzeichen, Spiegel, Felgen; Lack = Klarlack-Metallic; **2 Detailstufen**
  (nah bis 45 m / Fernmodell) mit Instanzen, Federung, Brems-/Blinklicht.
- **NPCs** (`characters/human.ts`, `build.ts`, `face.ts`, `poses.ts`): geriggtes Modell, Kleidung über Körperregionen
  (Farben + Stoffstruktur im Shader), Gesicht/Frisur/Bart/Brille/Hut aus Baukasten, Körperbau per Knochenskalierung,
  Mocap-Animationen (Gehen, Joggen, Sitzen …), Gesten, Blickrichtung, Blinzeln. **Keine LOD-Stufen**, je Figur
  2 Draw Calls + Schatten. Passanten 8–22 (an Sichtweite gekoppelt), Bewohner bis 14.
- **Vegetation** (`vegetation.ts`): Kronen aus verformten Ikosaedern, Pappeln, Nadelbäume, Büsche; instanziert je Art
  und 100-m-Kachel.
- **Straßenmöbel** (`streetFurniture.ts`, `streetscape.ts`): Laternen, Bänke, Mülleimer, Fahrradständer, Schilder,
  Markisen, Schaufenster.

**Vorhandene Optimierungssysteme**
- Statisches Batching je Material/Raum (`staticBatch.ts`), Geometrie-Sammler je Material und 100-m-Kachel
  (`geoBatch.ts`), Instanzen für Bäume, Fahrzeuge, Fenster.
- Render-Layer „Inneneinrichtung“: wird ausgeblendet, wenn die Spielfigur **> 30 m** vom Firmengebäude entfernt ist.
- Fahrzeug-LOD (2 Stufen), periodische Schattenaktualisierung, GTAO-Ausschlüsse, Bloom in halber Auflösung.
- Wohnungsinnenräume werden bei Bedarf gebaut (`ensureInterior`), nicht alle auf einmal.
- **Fehlt:** Gebäude-/Objekt-LOD, Occlusion Culling (in Godot vorhanden, in Three.js nicht), NPC-LOD,
  Licht-Culling, Kachel-Streaming der Stadt, GPU-Zeitmessung.

**Grafikmenü (Einstellungen)**
- Voreinstellung Niedrig/Mittel/Hoch/Ultra, Schatten (aus–ultra), Texturen, Sichtweite (innen 22–120 m,
  außen 140–480 m), Beleuchtung, Effekte (Bloom/MSAA/GTAO), Renderauflösung 50–100 %, Leistungsanzeige
  (FPS, Draw Calls, Dreiecke). Gespeichert im Spielstand-Store (`settings`).
- **Fehlt gegenüber Auftrag:** Reflexionsqualität, NPC-Dichte (nur indirekt über Sichtweite), Vegetationsqualität,
  Anti-Aliasing getrennt von Effekten, VSync (im Browser technisch nicht abschaltbar – siehe 3.).

### 1.4 Messung der Ausgangslage

**Verfahren:** DEV-Server (Vite), neues Testspiel in eigenem Browser-Speicher (kein bestehender Spielstand berührt),
Fenster 1280×720, Voreinstellung **Hoch** (Standard), GPU **RTX 5060** (ANGLE/D3D11). Je Blickpunkt Teleport, 2,5 s
einschwingen, 3 s Bildrate über `requestAnimationFrame`; Draw Calls/Dreiecke aus der Leistungsanzeige. Die Obergrenze
liegt in dieser Umgebung bei ~95–98 FPS (Browser-Pane), d. h. Werte darunter sind echte Last.

| Blickpunkt | Zeit | FPS | schlechtester Frame | Draw Calls | Dreiecke |
|---|---|---|---|---|---|
| Himmel (Referenz Obergrenze) | 13:00 | 94,6 | 16,1 ms | 268 | 1,51 Mio. |
| Büro Empfang | 13:00 | 96,6 | 15,1 ms | 408 | 1,36 Mio. |
| Firmenparkplatz | 13:00 | 92,9 | 16,1 ms | 446 | 1,72 Mio. |
| Wohnsiedlung | 13:00 | 88,8 | 17,6 ms | 655 | 2,65 Mio. |
| Wohnsiedlung | 22:30 | 78,0 | 16,9 ms | 608 | 2,04 Mio. |
| **Gewerbestraße (Verkehr, Läden)** | 13:00 | **57,1–59,3** | **24,8 ms** | **1.880–1.945** | 2,60–2,78 Mio. |
| **Gewerbestraße** | 22:30 | **59,2** | **26,5 ms** | 1.456 | 1,81 Mio. |

**Aufschlüsselung Gewerbestraße** (sichtbare Meshes im Bild, ohne Schatten-/AO-Durchgang): Statisch zusammengefasst 109,
**Werkbank-/Labor-/Rack-/Arbeitsplatz-Teile des Firmengebäudes ~480** (Spielfigur < 30 m vom Gebäude → Innenraum wird
gezeichnet, obwohl man auf die Straße schaut), Verkehr 104, Straßenraum 77, Stadt 47, Passanten 23. Jeder dieser Draw
Calls fällt zusätzlich im GTAO-Normalen-Durchgang und – als Schattenwerfer – in der Schattenkarte an.

Bildschirmfotos der Ausgangslage: `docs/screenshots/grafik-ausgangslage/` (01 Straße Tag, 02 Siedlung Tag,
03 Siedlung Nacht, 04 Gewerbestraße Abend, 05 Empfang, 06 Stadtfassaden).

---

## 2. Grafische Schwachstellen (gegenüber dem Referenzniveau)

| Bereich | Befund (Bildschirmfotos 01–06) |
|---|---|
| Gebäude außen | Quader mit gleichförmigem Fensterraster, keine Gesimse, Faschen, Fensterlaibungen mit Tiefe, Balkone, Regenrinnen, Sockel; Putz ohne Verschmutzung/Variation; Stadtgebäude wirken wie Platzhalter (06). |
| Fenster | Scheiben dunkel/flach, kaum Spiegelung, keine Rahmenprofile; nachts leuchten Fenster ohne Innenraum-Eindruck. |
| Dächer | Satteldächer einfarbig, keine Ziegelstruktur/Dachrinnen/Gauben (02). |
| Straßen | Asphalt gut (Poly Haven), aber keine Fahrbahnränder-Verschmutzung, Gullys, Flickstellen, Pfützen/Nässe; Bordstein schlicht. |
| Vegetation | „Kugelbäume“ aus Blobs, keine Blattkarten mit Alpha, Rasen ohne Halme/Variation (02). |
| Beleuchtung Tag | Schatten enden nach ~30 m → entfernte Gebäude/Bäume schattenlos, Bild wirkt flach (04, 06). Himmel ist ein reiner Farbverlauf ohne Wolken. |
| Beleuchtung Nacht | Grundhelligkeit zu hoch und gleichmäßig, Laternen erzeugen kaum Lichtkegel/Lichtinseln, keine nassen Reflexionen (03). |
| Fahrzeuge | Silhouetten gut; Reifen/Felgen und Innenraum einfach, kein Bremsscheiben-/Radkasten-Detail, Lack ohne Umgebungsreflexion der Straße. |
| NPCs | Ein Grundkörper für alle; Kleidung nur Farbregionen (keine eigenständigen Kleidungsmeshes), Gesichter stilisiert, Haare als Grundkörper. |
| Innenräume | Firmengebäude ordentlich (05); Wohnungen funktional, aber wenig Dekor/Materialvielfalt. |
| Kantenglättung | MSAA 4× auf HDR-Ziel; Glanzlichter auf Normalkarten flimmern ohne TAA. |

## 3. Technische Probleme

1. **Engine-Frage ungeklärt:** Auftrag nennt Godot, das Spiel läuft in Three.js (siehe 0./6.).
2. **Godot nicht installiert** → Godot-Arbeit ist hier aktuell nicht testbar (Regel 6 „nach jeder Phase testen“).
3. **Kein echtes Forward+/Clustered Lighting in WebGL:** jedes Licht kostet in jedem beleuchteten Pixel; 39 Lichter
   sind für einen WebGL-Forward-Renderer viel. Lichteranzahl-Änderungen erzwingen Shader-Neukompilierung (deshalb
   heute feste Pools).
4. **TAA:** Three.js-WebGL hat kein bewegungsvektor-basiertes TAA (`TAARenderPass` nur für Standbilder). Echtes TAA
   (TRAA) gibt es nur im **WebGPU-Renderer** (Three.js ≥ r17x, TSL-Nodes) – das wäre ein größerer Umbau inkl.
   Three.js-Update.
5. **SSR:** `SSRPass` (WebGL) ist teuer und artefaktanfällig; brauchbare SSR ebenfalls erst über WebGPU/TSL.
6. **VSync** lässt sich im Browser/Edge-App-Fenster nicht abschalten (`requestAnimationFrame` folgt immer der
   Bildwiederholrate). Möglich ist nur eine **FPS-Begrenzung** (30/60/Monitor).
7. Schattenbereich folgt der Spielfigur und springt bei Neuberechnung (Intervall 0,05–0,25 s) – bei schnellem
   Fahren sichtbar.
8. Prozedurale Canvas-Texturen werden beim Start erzeugt (CPU-Zeit beim Laden), kein Mipmap-/Kompressionsformat
   (KTX2/Basis) → mehr Grafikspeicher als nötig.

## 4. Performance-Risiken

| Risiko | Wirkung | Priorität |
|---|---|---|
| Innenraum des Firmengebäudes wird bis 30 m Abstand immer gezeichnet | ~480 Draw Calls ×3 Durchgänge auf der Gewerbestraße | **hoch** (billig zu beheben) |
| Draw Calls bis ~1.900 | CPU-Grenze in WebGL/ANGLE → < 60 FPS bereits auf RTX 5060 | **hoch** |
| 39 Punktlichter forward | GPU-Fragmentkosten wachsen linear mit Lichtern; schwächere GPUs brechen ein | **hoch** |
| 1.172 Schattenwerfer, Kleinteile werfen Schatten | Schattendurchgang teuer, obwohl Kleinteile unsichtbare Schatten werfen | mittel |
| Kein Gebäude-LOD/Occlusion Culling | Siedlung 2,65 Mio. Dreiecke | mittel |
| NPCs ohne LOD (8.012 Dreiecke + Skinning je Figur) | skaliert schlecht mit NPC-Dichte | mittel |
| Neue Details (Fassaden, Vegetation, Möbel) | jede Detailstufe kostet Draw Calls → nur mit Batching/Instanzen/LOD vertretbar | hoch (beim Ausbau) |
| GTAO + Bloom + MSAA 4× bei voller Auflösung (Ultra) | GPU-Last bei 1440p/4K | mittel |

## 5. Konkrete Verbesserungsvorschläge (priorisiert nach Nutzen/Aufwand)

1. **Sichtbarkeit Innenräume** nach Raum/Blickrichtung statt Abstand (Fenster-Portale), Kleinteile nur nah zeichnen.
2. **Licht-Budget:** feste Anzahl echter Lichter (z. B. 8/12/16 je Stufe) mit Zuweisung an die nächsten/sichtbaren
   Quellen; Rest als emissive Flächen + gefälschte Lichtinseln (Decals/Lightmap-Texturen am Boden).
3. **Kaskadierte Schatten** (CSM, 3 Kaskaden bis ~120–200 m) statt einer Karte um die Spielfigur; Kleinteile
   (< 0,3 m) werfen keine Schatten.
4. **Gebäude-LOD + Visibility Ranges:** Detailfassaden nah, vereinfachte Box + Fassadentextur fern; Objekte
   (Bänke, Mülleimer, Schilder) ab Entfernung ausblenden.
5. **Fassaden-Bausatz:** Gesimse, Faschen, Laibungstiefe, Fensterprofile, Balkone, Sockel, Regenrinnen – instanziert.
6. **PBR-Texturbibliothek (CC0)**: Putz, Klinker, Dachziegel, Beton, Holz, Gehwegplatten, Rasen – 1K/2K, KTX2-komprimiert.
7. **Himmel/Umgebung:** HDRI-Himmel je Tageszeit (CC0) bzw. physikalischer Himmel + Wolkenschicht, daraus PMREM.
8. **Nacht:** niedrigere Grundhelligkeit, warme Lichtinseln, Laternenkegel, emissive Schaufenster, Nässe-Option.
9. **NPC-LOD** (nah: volles Rig; mittel: weniger Knochen/Dreiecke; fern: instanzierte Impostor/vereinfachte Figur).
10. **Grafikmenü erweitern** (Reflexionen, NPC-Dichte, Vegetation, AA getrennt, FPS-Begrenzung).

---

## 6. Engine-Entscheidung (vor jeder Umsetzung nötig)

| | **A – Three.js-Welt verbessern** (Empfehlung) | B – Godot wieder zur Spielwelt machen | C – nur Godot-Projekt verbessern |
|---|---|---|---|
| Wirkung im Spiel | sofort, jede Phase | erst nach vollständiger Portierung | **keine** (wird nicht ausgeliefert) |
| Aufwand | mittel, schrittweise | sehr hoch: ~24.500 Zeilen Welt + N1/W1–W7 nach GDScript portieren, Fensterintegration (A1–A7) rückgängig machen | mittel |
| Technische Obergrenze | WebGL 2: kein Clustered Lighting, kein TAA/SSR ohne WebGPU-Umbau | Forward+ (Clustered Lighting, TAA/FSR2, SSR, SDFGI/VoxelGI, Occlusion Culling, Auto-LOD) | wie B |
| Risiko für bestehende Mechaniken | gering (gleiche Codebasis, Tests vorhanden) | hoch (Doppelpflege, Regressionsgefahr) | keins, aber nutzlos |
| Regeln des Auftrags (keine großen Umbauten ohne Analyse, Mechaniken erhalten) | erfüllt | verletzt ohne gesonderten Migrationsplan | erfüllt, verfehlt aber das Ziel |

**Empfehlung: A.** Die Wünsche „Forward+, TAA, SSR“ sind Godot-Begriffe; ihre Wirkung (viele Lichter, ruhige Kanten,
Spiegelungen) wird in A durch Licht-Budget, MSAA/SMAA, Umgebungs-Maps und gezielte Reflexionen erreicht. Ein
späterer Wechsel auf den **WebGPU-Renderer von Three.js** (echtes TAA, SSR, schnellere Lichter) ist als optionale
Phase 2b vorgesehen und erst nach einer Machbarkeitsmessung zu entscheiden.
Option B ist nur sinnvoll, wenn langfristig ohnehin eine native Engine gewünscht ist – dann als eigenes Projekt mit
eigenem Migrationsplan, nicht als „Grafik-Update“.

---

## 7. Implementierungsplan (für Option A)

Grundsätze: jede Phase eigener Commit, vorher/nachher-Messung mit denselben Blickpunkten (Abschnitt 9), Typprüfung und
`npm test` grün, Bildschirmfotos in `docs/screenshots/grafik-phaseN/`. Neue Systeme als eigene Module unter
`src/world/gfx/`; bestehende Szenenaufbauten werden erweitert, nicht ersetzt. Keine neuen npm-Abhängigkeiten
(alles Nötige liegt in `three/examples/jsm`).

### Phase 2 – Rendering-Konfiguration
- **2.1 Leistungs-Grundlage zuerst** (sonst kostet jede Verbesserung FPS):
  Innenraum-Sichtbarkeit nach Blickrichtung/Portal (`World.ts`, `INTERIOR_RANGE`), Kleinteile ohne Schatten,
  Licht-Budget-Manager (`gfx/lightBudget.ts`) mit festen Pools je Stufe.
- **2.2 Schatten:** CSM (`three/examples/jsm/csm/CSM.js`) mit 2–4 Kaskaden je Stufe, statische Kaskaden selten
  neu rendern; Bias-Abgleich gegen Akne.
- **2.3 Tonemapping/Belichtung:** ACES beibehalten und gegen **AgX/Neutral** (in r170 enthalten) vergleichen – nur
  wechseln, wenn sichtbar besser (Farbtreue Schaufenster/Lack). Belichtung tageszeitabhängig feinjustieren.
- **2.4 Umgebung:** physikalischer Himmel (`Sky`-Shader) + Wolkenschicht, daraus PMREM je Tageszeit-Schritt;
  Nebel exponentiell mit Höhenabfall.
- **2.5 AA:** MSAA bleibt; optional SMAA (`SMAAPass`) für „Niedrig/Mittel“ ohne MSAA-Kosten. Glow/Bloom-Schwelle so,
  dass nur Lichter/Emission leuchten.
- **2.6 Reflexionen:** Umgebungs-Maps für Lack/Glas; Fenster mit Fake-Interior-/Reflexions-Shader; nasse Straße
  nachts über Rauheits-/Pfützenkarte + Umgebungs-Map (kein volles SSR).
- **2b (optional, separat entscheiden):** Machbarkeitsprototyp WebGPU-Renderer (Three.js-Update, TSL, TRAA, SSR,
  GTAO-Node) in einem Testzweig; Übernahme nur bei messbarem Gewinn und ohne Funktionsverlust.
- **Abnahme:** Gewerbestraße ≥ 60 FPS stabil bei „Hoch“ (Ziel ≥ 75), Schatten sichtbar bis ≥ 120 m, keine neuen
  Konsolenfehler, alle Tests grün.

### Phase 3 – Einheitliches Grafiksystem (Materialien)
- `gfx/materialLibrary.ts`: benannte PBR-Materialien (Putz hell/dunkel, Klinker, Beton, Dachziegel, Asphalt,
  Pflaster, Lack, Chrom, Gummi, Glas, Stoff, Holz, Laminat, Fliesen, Metall gebürstet, Laub, Rinde, Rasen) mit
  Albedo/Normal/Rauheit/(Metall, AO) und Weltraum-UVs; Qualitätsstufen 512/1K/2K.
- Texturen: CC0 (Poly Haven / ambientCG), Lizenzdatei wie bestehend, Kompression **KTX2/Basis**
  (`KTX2Loader` aus three/examples; Transcoder-Dateien lokal ablegen) – Ladezeit und Grafikspeicher sinken.
- Prozedurale Canvas-Texturen bleiben als Rückfallebene (fehlt eine Datei → kein Absturz, kein leeres Material).
- **Abnahme:** gleiche Draw-Call-Zahl wie vorher (Materialien werden geteilt), Grafikspeicher je Stufe gemessen.

### Phase 4 – Umgebung
- **Fassaden-Bausatz** (`gfx/facadeKit.ts`): Sockel, Gesimse, Faschen, Laibungen, Fensterprofile/-sprossen, Balkone,
  Regenrinnen/Fallrohre, Dachziegel, Gauben – instanziert je Kachel, Varianten per Saatwert. Stadtgebäude,
  Siedlungshäuser und Firmengebäude nutzen denselben Bausatz.
- **Fenster:** Fake-Interior (Raumtiefe per Shader, Vorhänge, Licht nachts) statt flacher Scheibe – kostet keinen
  Innenraum-Draw-Call.
- **Straßen:** Bordstein mit Fase, Rinnen, Gullys, Flickstellen/Verschmutzung als Decals, Fahrbahnmarkierung mit Abrieb.
- **Vegetation:** Kronen mit Blattkarten (Alpha-Test) + Wind im Vertex-Shader, Rasen-Variation, Hecken mit Struktur;
  3 Qualitätsstufen.
- **Straßenmöbel:** Ergänzung um Hydranten, Verteilerkästen, Poller, Container, Litfaßsäule, Bushaltestelle,
  Verkehrsschilder-Varianten (eigene Designs, lizenzfrei).
- **Beleuchtung:** Laternenlichtinseln, Schaufenster emissiv, warmes/kaltes Licht je Lampentyp.
- **Innenräume:** Wohnungen mit mehr Dekor-Varianten (Bilder, Pflanzen, Teppiche, Lampen), Materialvielfalt.
- **Qualitätsprüfung:** automatischer Test auf offene Flächen/fehlende Wände (Raycast-Raster je Haus) und
  Bildschirmfoto-Rundgang.

### Phase 5 – Fahrzeuge und NPCs
- **Fahrzeuge:** Reifenprofil-/Flankentextur, Felgen-Varianten mit Speichen und Bremsscheibe, Radkasten-Schatten,
  einfacher Innenraum (Sitze, Armaturenbrett, Lenkrad) für die Nah-Stufe, Scheinwerfer mit Reflektor-Map,
  Lack mit Klarlack-Flakes; dritte Detailstufe (Impostor) ab ~150 m.
- **NPCs:** eigenständige Kleidungsmeshes über dem Rig (Jacke, Hemd, Hose, Rock, Mantel, Schuhe – je 2–3 Varianten),
  Haar-Meshes statt Grundkörper, Gesichts-Texturen (Hauttöne, Augen, Augenbrauen) mit Normalkarte, mehr Körperbauten;
  **NPC-LOD** (nah volles Rig, mittel reduziertes Mesh, fern instanzierte vereinfachte Figur).
  Optional: zusätzliche CC0-Animationen aus derselben Quaternius-Bibliothek.
- **Abnahme:** NPC-Dichte „hoch“ (≥ 30 Passanten) ohne FPS-Verlust gegenüber heute (22).

### Phase 6 – Performance
- Mesh-LOD für Gebäude/Möbel/Vegetation (`gfx/lod.ts`, eigene einfache Vereinfachung bzw. handgebaute Fernformen).
- Visibility Ranges (Ausblenden + Ein-/Ausblend-Hysterese) je Objektklasse und Stufe.
- **Occlusion Culling:** CPU-Verdecker je Gebäudeblock (wie in Godot) mit Blockweiser Prüfung gegen die Kamera;
  alternativ Portal-Sichtbarkeit für Innenräume.
- NPC-LOD, Licht-Budget, Schattenwerfer-Filter (aus Phase 2/5 zusammengeführt).
- Dynamisches Laden: Stadt in 100-m-Kacheln (vorhanden für `geoBatch`) – Kacheln außerhalb Sichtweite + Puffer
  werden entladen/ausgeblendet; Wohnungsinnenräume weiterhin bei Bedarf.
- Texturgrößen je Stufe (KTX2-Mip-Stufen), Draw-Call-Reduktion durch weiteres Batching.
- **Leistungstests** (Abschnitt 9) als DEV-Befehl `bench` – reproduzierbar, Ergebnis als JSON/Tabelle.

### Phase 7 – Grafikmenü
Bestehendes Menü (`src/ui/Menus.ts`, `src/state/settings.ts`, `src/world/graphicsProfile.ts`) erweitern – kein
neues Menüsystem:

| Option | Stufen | Status heute |
|---|---|---|
| Texturqualität | niedrig/mittel/hoch/ultra | vorhanden |
| Schattenqualität | aus–ultra (+ Kaskaden/Reichweite) | vorhanden, erweitern |
| Beleuchtungsqualität | einfach/standard/hoch (+ Licht-Budget) | vorhanden, erweitern |
| Reflexionsqualität | aus/einfach/hoch | **neu** |
| Sichtweite | kurz–maximal | vorhanden |
| NPC-Dichte | gering/normal/hoch/sehr hoch | **neu** (heute an Sichtweite gekoppelt) |
| Vegetationsqualität | niedrig/mittel/hoch | **neu** |
| Anti-Aliasing | aus/SMAA/MSAA 2×/4× (/TAA nur mit WebGPU) | **neu** (heute Teil von „Effekte“) |
| VSync / FPS-Begrenzung | Monitor / 60 / 30 (echtes VSync-Aus im Browser nicht möglich) | **neu** |
| FPS-Anzeige | an/aus | vorhanden |

Speicherung wie heute über `settings` (mit Standardwerten für ältere Spielstände), Voreinstellungen angepasst, Tests in
`tests/` für `graphicsProfile` und `graphicsPatch` erweitert.

### Grobe Reihenfolge und Umfang

| Schritt | Inhalt | Umfang |
|---|---|---|
| 1 | Phase 2.1 Leistungs-Grundlage (Innenraum-Sichtbarkeit, Licht-Budget, Schattenwerfer) + `bench`-Befehl | klein |
| 2 | Phase 2.2–2.6 Rendering | mittel |
| 3 | Phase 7 Menü (früh, damit neue Stufen sofort einstellbar sind) | klein |
| 4 | Phase 3 Materialien + Texturbibliothek | mittel |
| 5 | Phase 4 Umgebung (Fassaden, Straßen, Vegetation, Licht, Innenräume) | groß |
| 6 | Phase 5 Fahrzeuge und NPCs | groß |
| 7 | Phase 6 LOD/Occlusion/Streaming + Abschlussmessung | mittel |

---

## 8. Asset-Strategie und Lizenzen

- Bisher bewusst **keine fremden Modelle/Texturen** außer CC0 (Poly Haven, Quaternius). Das Referenzniveau (Fotos 2,
  4, 7) ist mit reinen Grundkörpern **nicht** erreichbar – realistische Oberflächen brauchen fotobasierte PBR-Texturen,
  Vegetation Blattkarten.
- Vorschlag: ausschließlich **CC0**-Quellen (Poly Haven, ambientCG, Quaternius), jede Datei mit Herkunft in einer
  Lizenzliste; keine Marken, keine Inhalte aus kommerziellen Spielen.
- Budget: Download-Größe heute 11 MB `public/`; Ziel ≤ ~60 MB zusätzlich mit KTX2.

## 9. Test- und Messverfahren

- Blickpunkte (fest, reproduzierbar): **freie Straße**, **Gewerbestraße mit vielen Fahrzeugen**, **viele NPCs**
  (`npc 30`), **Wohnsiedlung**, **Innenraum Büro + Wohnung**, **Nacht mit vielen Lichtquellen** (Gewerbestraße 22:30),
  je Voreinstellung Niedrig/Hoch/Ultra.
- Kennzahlen: Ø-FPS, 1 %-Low/schlechtester Frame, Draw Calls, Dreiecke, Lichter, Grafikspeicher, Ladezeit Welt.
- Vor jeder Phase Messung „vorher“, danach „nachher“ – Tabelle in diesem Dokument.
- Funktionsprüfung: Typprüfung, `npm test` (210 Tests), Rundgang (Büro → Parkplatz → Fahrt → Kunde → Siedlung →
  Wohnung → Keller), keine Konsolenfehler.

## 10. Offene Entscheidungen

1. **Engine:** A (Three.js, empfohlen), B (Godot-Neuportierung) oder C (nur Godot)?
2. **Assets:** Dürfen CC0-Texturen/-Modelle (Poly Haven, ambientCG, Quaternius) in größerem Umfang eingebunden werden?
3. **WebGPU-Prototyp (2b):** gewünscht, oder vorerst bei WebGL bleiben?
4. **Mindest-Hardware** für 60 FPS bei „Mittel“ (z. B. GTX 1060 / integrierte Grafik)?

---

## 11. Protokoll

| Datum | Phase | Änderung | Geprüft |
|---|---|---|---|
| 24.11.2026 | 1 | Analyse beider Welten, Ausgangsmessung, Bildschirmfotos, dieser Plan. **Keine Codeänderung.** | Messung im DEV-Server (eigener Testspeicher), Server danach beendet |
| 24.11.2026 | 1 | Entscheidung **Option B**; Portierungsplan Teil B (Abschnitte 12–18). **Keine Codeänderung.** | – |
| 24.11.2026 | G0 | Entscheidungen U1 / First+Third Person / Funktions-Stopp; Godot 4.7.2 installiert; Godot-Tests und -Messung (Abschnitt 19). | 6 Godot-Tests grün (ohne Kern), Benchmark, isolierter Test-Kern |
| 24.11.2026 | G0 | Weltexport (Siedlung, Straßenraum, Testfälle), SkyModel + Logiktest, `godot:coretest`, Lichterpool-Fix (Abschnitt 19). Commit `86fe363`. | `npm test` 210/210, alle Godot-Tests mit und ohne Kern |
| 24.11.2026 | G1 | (Commit `4d77bdc`) Rendering-Grundlage: Himmel-Shader mit Wolken, ACES, Schatten bis 300 m, TAA/SMAA/FSR 2.2, Reflexionen, Anisotropie, VSync/FPS-Limit/FPS-Anzeige, Grafikmenü neu (Abschnitt 20). Auto-Belichtung geprüft und verworfen. | gfxtest 29 Prüfungen, alle Godot-Tests mit und ohne Kern, Messung 3 Stufen × Tag/Nacht |
| 24.11.2026 | G2 | (Commit `0e2daa0`) Materialbibliothek: 18 CC0-PBR-Sätze (Poly Haven), Farbmodi photo/neutral/flat, Makro-Variation, prozeduraler Rückfall (Abschnitt 21). | gfxtest +6 Prüfungen, alle Godot-Tests mit und ohne Kern, Messung 3 Stufen |
| 24.11.2026 | G3 | (Commit `ce22112`) Ich-Perspektive (Standard) + Third Person (V), Bewegung/Einstellungen wie Hauptspiel, Zielen mit Sichtprüfung, Schnellzugriff 1–5, Lampe, Ablegen/Aufheben; Fassade nachgebessert (Abschnitt 22). | playertest (22), inventorytest mit Kern, alle bisherigen Tests, `npm test` 210/210 |
| 24.11.2026 | G4 | Einrichtung des Stammgebäudes 1:1 aus dem Hauptspiel (glTF-Export, DEV-Befehl `export-innenraum`), zusammengefasst zu 112 Meshes, Raumlichter, Möbel-Kollision; Anbau → G4b, Keller → G9 (Abschnitt 23). | worldtest erweitert (+Rückfall), alle Tests mit/ohne Kern, `npm test` 210/210, Release-Build |
| 25.11.2026 | G6a | Vegetation komplett neu: prozedurale Bäume (6 Arten × 3 Varianten × 3 LOD), Laubhecken, Sträucher, Beete, Kübel, Gras/Wildpflanzen mit Wind, Rasenboden mit Übergängen, Grafikoption „Vegetation“ (Abschnitt 24). | vegtest (neu, 13), alle Godot-Tests ohne und mit Kern, Messung vorher/nachher |
| 25.11.2026 | G5a | Oberfläche der Welt in Godot: HUD, Hauptmenü mit „Neues Spiel“ (Kern: `core.newGame` mit Sicherung), Pause, Einstellungen je PC, Steuerung, Inventarfenster mit Drag & Drop, Stadtplan mit Klick-Ziel, DEV-Konsole (nur DEV-Kern) (Abschnitt 25). | uitest (neu, 35), uicoretest mit DEV-Kern (neu), alle Godot-Tests ohne/mit Kern, `npm test` 210/210, Typprüfung |
| 25.11.2026 | G6 | Stadt und Straßenraum: Fassaden-Bausatz (echte Fensteröffnungen, Raumtiefe-Fenster, Türen, Balkone, Bürobänder, Gesimse) mit LOD je Block, 41 Schaufenster mit Ladeninnerem/Markise/Schild, 602 Straßenmöbel, 168 Verkehrszeichen, Rinnsteine, Schachtdeckel, Parkplätze, Hintergrundbebauung, Paketstation, Nachtlicht (Abschnitt 26). | citytest (neu, 14), alle Godot-Tests ohne/mit Kern, `npm test` 210/210, Messung vorher/nachher |
| 25.11.2026 | G7 | Fahrzeuge: Geometrie-Export aus dem Fahrzeuggenerator des Hauptspiels (10 Klassen, Innenraum, Räder, Lichter), 3 Detailstufen, KI-Verkehr und 162 geparkte Autos als Modelle mit Federung/Bremslicht/Blinker, Firmenwagen im Klassenmodell, Ich-Perspektive im Fahrzeug (V) (Abschnitt 27). | cartest (neu, 14), alle Godot-Tests ohne/mit Kern, `npm test` 210/210, A/B-Messung gegen G6 |
| 26.11.2026 | G8 | Menschen: Menschenmodell mit Skelett und Animationen (Quaternius, CC0), Kleidung je Körperregion, Körperbau, Kopf-Baukasten und Gesichter mit Mimik im Shader, Gesten; Passanten mit Gehweg-Navigation, Bankfiguren, Kundenfiguren, Personal an den Plätzen und Besucher am Empfang aus dem Spielstand; Grafikoption „Passanten“ (Abschnitt 28). | peopletest (neu, 26), alle Godot-Tests ohne/mit Kern, `npm test`, A/B-Messung gegen G7 |
| 26.11.2026 | G9a | Wohnsiedlung „Rosenhang“: Geometrie aus dem Hauptspiel (Außen + Innenräume, Export aus denselben Funktionen), Hecken/Büsche/Bäume aus der Godot-Vegetation, Fensterlicht nach Tagesablauf (Kern), Innenräume nach Entfernung, Kollision, Klingelschilder (Abschnitt 29). | restest (neu, 15), Kerntest, alle Godot-Tests, `npm test`, Hauptspiel im Browser geprüft |
| 26.11.2026 | G9b | Bewohner der Siedlung: Menschen in den Wohnungen nach dem NPC-System des Kerns (schlafen, Sofa, Schreibtisch, Küche), Wege über Innentüren und Treppe, Kommen und Gehen über den Gartenweg, Kinder auf den Spielplätzen, Raumleuchten (Abschnitt 30). | residentstest (neu, 9), Kerntest, Godot-Tests, `npm test` |
| 26.11.2026 | G9c | Keller: glTF-Export aus dem Hauptspiel (DEV-Befehl `export-keller`) mit Vorlagen der zustandsabhängigen Teile, Keller unter der Welt, Zugang über Kellertür/Treppe, Monitore/Rechner/Regale/Bestand/Pakete nach Spielstand (`core.keller`), Pakete auspacken, Versiegelung und Alarm, Kellerlicht ohne Tageslicht (Abschnitt 31). | kellertest (neu, 13), Kerntest, alle Godot-Tests, `npm test` |
| 27.11.2026 | G9d | Einbruch in Wohnungen: Planung nachts an Türen und gekippten Fenstern (`core.homePlan`), Schloss-Minispiel, begehbares Haus (Wände mit Türen, Geschossdecken, Treppe, Möbel), Durchsuchen und Geräte einpacken, Geräusche wecken Bewohner, Sehen und Polizei, Ducken, Verlassen (Abschnitt 32). | homebreaktest (neu, 16), Kerntest, alle Godot-Tests, `npm test` |
| 27.11.2026 | G9e | Nachteinbrüche in Kundengebäude: Innenräume der vier Gebäudetypen aus dem Hauptspiel (DEV-Befehl `export-orte`), Erkunden/Planen an der Front (`core.nightPlan`), Beute, Alarmanlage, schwenkende Kameras mit Sichtfeld, Wache mit Taschenlampe (Port von `stepGuard`), Verdachtsbalken, Ducken, Tasche (`core.nightBag`), Verlassen und Festnahme (Abschnitt 33). G9 damit abgeschlossen. | nighttest (neu, 11), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G10 | Audio: alle 21 Geräusche des Hauptspiels prozedural in Godot (gleiche Bausteine wie `AudioSystem.ts`, beim Start im Hintergrund vorberechnet), Kern-Geräusche und Meldungston, Schritte, Türen/Schubladen/Fahrzeug/Klingel/Keller/Einbruch, Raumklang (Server-Brummen, Lüftung), Fernseher und Musik aus den Wohnungen, Tippen im Hauptbüro, Stufenaufstieg (Abschnitt 34) | audiotest (neu, 13), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G4b | Anbau-Ausstattung nach Spielstand: Bausteine aus dem Hauptspiel (DEV-Befehl `export-anbau`), Räume erst nach Anmietung eingerichtet und beleuchtet, Mietschilder, Empfangslounge, 18 Stellplätze mit Markierung bzw. aufgestellter Einrichtung, Lieferkisten tragen und aufstellen (`installFurniture`, `core.placeCrate`), Montageplatz 2; Mietschilder nicht mehr fest im Stammgebäude (Abschnitt 35) | annextest (neu, 11), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G5b | NexOS am Arbeitsplatz-PC: Anmeldung, Fenster-Manager mit Taskleiste und Zählern, alle 9 Apps (Posteingang, Tickets, Fernwartung, Terminal, Serververwaltung, Firmenübersicht, Wissensdatenbank, Notizen, Datenträger-Analyse) als Ansichtsmodelle aus dem Kern (`core/osViews.ts`) mit gemeinsamem Godot-Renderer (`ViewBlocks`); asynchrone Kernfunktionen; Neuzeichnen nur bei inhaltlicher Änderung (Abschnitt 36) | nexostest mit Kern (neu, 15), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G5c | Firmenmenü (Tab) mit allen 12 Bereichen: die unveränderten HTML-Ansichten laufen im Kern (DOM-Ersatz `core/domShim.ts`), `core/uiBridge.ts` übersetzt sie in Blöcke (Karten, Spalten, Tabellen, Diagramme als SVG, Eingaben) und löst ihre Handler aus (Abschnitt 37) | companytest mit Kern (neu, 9), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G5d (1) | Server-Manager als Werkzeugfenster: die Klasse `ServerConsole` des Hauptspiels läuft im Kern (Brücke für Oberflächenklassen: `core.panelOpen/View/Event/Close`), Godot zeigt sie mit `ToolPanel`; Monitoring-Konsole im Serverraum, Öffnen aus NexOS und Tickets, Linux-Konsole mit Enter (Abschnitt 38) | servertest mit Kern (neu, 7), Kerntest, alle Godot-Tests, `npm test` |
| 01.12.2026 | G5e (1) | Keller-Oberfläche (Schattenmarkt, Ausrüstung, Bestellungen, Lager, Arbeitsbank, Nacht & Beute, Wallet, Zugriff, Ausbau, Protokoll) über die Klassen-Brücke; Echtzeit-Minispiel „Zugriff“ mit Animationstakt im Kern, Leertaste aus Godot und schneller Aktualisierung (Abschnitt 39) | kelleruitest mit Kern (neu, 5), alle Godot-Tests, `npm test` |
| 01.12.2026 | G5d (2) | Netzwerk-Labor über die Klassen-Brücke: Topologie als SVG mit Trefferflächen (Geräte, Kabel), Zeigerereignisse aus Godot (anklicken, verkabeln, ziehen), Texte über SVG-Bildern (auch Diagramme des Firmenmenüs), Bedienpunkte auf Möbeln an deren Kante (Abschnitt 40) | netlabtest mit Kern (neu, 5), alle Godot-Tests, `npm test` |
| 01.12.2026 | G5d (3) | PC-Montage über die Klassen-Brücke (Arbeitsschritte, Teilewahl, Funktionstest; Fertigstellen/Kundengerät wie Game.ts), Teileliste statt WebGL-Vorschau, „Zum Großhandel“ öffnet das Firmenmenü; Montageplatz in der Werkstatt und Montageplatz 2 im Anbau (Abschnitt 41) | pcbuildtest mit Kern (neu, 6), alle Godot-Tests, `npm test` |
| 01.12.2026 | G5e (2) | Charakter-Editor im Pausemenü: Optionen, Sperren nach Unternehmensstufe, Statur-Regel, Zufall/Standard aus dem Kern (`core.avatar*`), Vorschau mit dem Menschen aus G8 (drehbar, Bewegungen, Ausdrücke), Speichern über `store.setAvatar` (Abschnitt 42). **G5 damit abgeschlossen.** | avatartest mit Kern (neu, 7), alle Godot-Tests, `npm test` |
| 02.12.2026 | G11 | Patches nur mit geänderten Teilbereichen (27,5 → 2,9 KB/s), Benchmark mit allen 6 Szenarien und GPU-/CPU-Renderzeit, Verdecker für Firmengebäude und Wohnhäuser, Voreinstellung „Niedrig“ beim ersten Start auf integrierter Grafik; Messung Niedrig/Mittel/Hoch auf der iGPU (Abschnitt 43) | Kerntest (Patchgröße), alle Godot-Tests, `npm test` |

---
---

# Teil B – Godot wird wieder die Spielwelt (Portierung + Grafik-Upgrade)

## 12. Ausgangslage für die Portierung

**Was bleibt, wie es ist (wird nicht portiert):**

| Bereich | Umfang | Warum es bleibt |
|---|---|---|
| Spielkern `core/` + Spielregeln `src/systems` | ~17.300 Zeilen | Läuft bereits als Node-Prozess; **jede Systemfunktion ist für Godot automatisch aufrufbar** (`core/api.ts` registriert alle Exporte aus `src/systems`, Godot ruft sie mit `CoreClient.call_core("<modul>.<funktion>", …)` auf). |
| Spielstand, Speichern, Uhr, Synchronisation | – | Eine Spielstand-Datei im Kern, Patches an Godot (`state_changed`). Spielstände bleiben kompatibel. |
| Spieldaten `src/data` | ~5.300 Zeilen | Bleiben in TypeScript die **einzige Quelle**; Godot liest sie als JSON (`npm run world:export`, wird erweitert). |
| Tests `tests/` | 210 Tests | Laufen weiter gegen Kern und Daten. |
| Launcher, Update-System | – | Wird am Ende nur umgestellt (startet wieder die Godot-Welt statt des Edge-Fensters). |

**Was portiert werden muss (Three.js/HTML → Godot):**

| Bereich | TS-Umfang | Stand in Godot |
|---|---|---|
| Welt-Darstellung `src/world` | ~24.500 Zeilen | ~7.100 Zeilen vorhanden: Firmengebäude (vereinfacht), Stadt, Verkehr, Fahrzeug, GPS/Minikarte, Kundenbesuch, Laderaum, Tageszeit, Grafikmenü |
| Oberfläche `src/ui` (HUD, Menüs, NexOS, Firmenmenü, Serverkonsole, Netzwerklabor, PC-Montage, Keller-UI, Inventar, Charakter-Editor) | ~9.800 Zeilen | nur HUD-Teile, Besuchsdialog, Werkbank-Panel |
| Spieler, Kollision, Interaktion `src/player`, `src/physics`, `src/interaction`, `src/systems/items` | ~1.050 Zeilen | Third-Person-Spieler, Türen, Tragen (Godot-Physik) |
| Audio `src/systems/audio` (prozedural, Web Audio) | ~360 Zeilen | nicht vorhanden |
| Spielablauf `src/core/Game.ts` u. a. (Modi, Pause, Tastenbelegung, DEV-Konsole) | ~1.450 + DEV ~500 Zeilen | teilweise (`world_main.gd`) |

Gut portierbar, weil ohne Three.js: `crowd.ts` (Passanten-Navigation), `trafficSim.ts`, `navigation.ts`,
`vehicleDrive.ts`, `characters/poses.ts`, `animator.ts`, `behaviour.ts`, `atmosphere.ts`, `streetFurniture.ts`
(Anordnung), `carSpecs.ts`, `mapProjection.ts` – zusammen ~3.700 Zeilen reine Logik mit vorhandenen Tests.

**Wichtigste Abweichung im Spielgefühl:** Das Hauptspiel ist **First Person** (zu Fuß), Godot ist **Third Person**.
Vorschlag: beide Ansichten in Godot (Umschalten per Taste), Standard First Person wie bisher.

## 13. Zielarchitektur

```
Spielkern (Node, unverändert)  ◄── WebSocket 127.0.0.1 + Token ──►  Godot 4.7 (einziges Spielfenster)
  Spielregeln, Spielstand, Uhr                                       Welt, Grafik, Spieler, NPCs, Verkehr,
  alle Systemfunktionen aufrufbar                                    Audio, gesamte Oberfläche (Control-Nodes)
        ▲
  src/data (TS) ── npm run world:export ──► godot/data/*.json  (Stadt, Gebäude, Siedlung, Wohnungen, Figuren …)
```

Regeln:
1. **Keine Spielregeln in GDScript.** Godot stellt dar, nimmt Eingaben an, simuliert Bewegung/Animation; alles, was
   den Spielstand ändert, geht über `call_core`. (So wie bisher in Godot-Phase 7–9.)
2. **Daten nur aus TypeScript** – Export als JSON, ein Test prüft, dass die Godot-Kopie aktuell ist (gibt es schon
   für `world.json`).
3. **Reine Logik wird 1:1 übertragen** (gleiche Parameter, gleiche Abläufe). Zu jedem portierten Logikmodul erzeugt
   TypeScript **Testfälle als JSON** (Eingabe → erwartetes Ergebnis), die ein Godot-Headless-Test nachrechnet.
4. **Modular:** je Bereich ein Ordner unter `godot/scripts/` (`world/`, `city/`, `residential/`, `people/`,
   `vehicles/`, `ui/`, `gfx/`, `audio/`), Szenen als `.tscn` wo sinnvoll (UI, Figuren, Fahrzeuge).
5. **Parallelbetrieb:** Bis Godot alle Funktionen hat, bleibt die **Three.js-Version die ausgelieferte Version**.
   Umgestellt wird erst nach bestandener Paritätsliste (Abschnitt 16). Bis dahin neue Spielfunktionen nur im Kern
   bzw. in beiden Welten (Empfehlung: Funktions-Stopp für die Three.js-Welt während der Portierung).

### 13.1 Oberfläche – Entscheidung nötig

Godot kann keine HTML-Oberfläche anzeigen. Für NexOS, Firmenmenü, Serverkonsole usw. gibt es drei Wege:

| | U1 – alles in Godot nachbauen (Empfehlung) | U2 – zweites Fenster für Computer-Oberflächen | U3 – Browser-Plugin in Godot |
|---|---|---|---|
| Ergebnis | ein Fenster, einheitliche Optik, Controller-fähig | Godot-Fenster + Edge-Fenster bei Bedarf | ein Fenster |
| Aufwand | groß (~9.800 Zeilen UI) | klein | mittel |
| Risiko | Zeit | genau das Zwei-Fenster-Problem, das zu A1–A7 führte | native Zusatz-DLLs (CEF/WebView), unsigniert → Smart App Control blockiert; widerspricht Regel 9 |

Empfehlung **U1**, in Stufen: zuerst alles, was man in der Welt braucht (HUD, Menüs, Einstellungen, Inventar, Karte),
danach die Computer-Anwendungen einzeln. Während der Entwicklung kann U2 als **reine Übergangshilfe im DEV-Build**
dienen, damit das Spiel in Godot früh durchspielbar ist – ausgeliefert wird U2 nicht.

### 13.2 Grafik in Godot (Teil des Upgrades)

| Auftrag | Umsetzung in Godot 4.7 Forward+ |
|---|---|
| Renderer | **Forward+** (Clustered Lighting → viele Laternen/Raumlichter ohne den WebGL-Engpass) |
| TAA | TAA bzw. **FSR 2.2** (Kantenglättung + Hochskalierung), MSAA als Alternative |
| SSAO | SSAO (ab Mittel), SSIL ab Hoch |
| SSR | SSR ab Hoch, gezielt (nasse Straße, Glas, Lack); sonst ReflectionProbes |
| Glow | Glow nur über Emission/HDR-Schwelle (Laternen, Schaufenster, Scheinwerfer) |
| Tonemapping | **ACES vs. AgX** im direkten Vergleich (heute AgX) – Entscheidung nach Bildvergleich |
| Schatten | Sonne mit 4 Kaskaden (PSSM) bis ~200 m, Schattenwerfer gefiltert, Positional Shadow Atlas für wenige Lampen |
| Umgebung | PhysicalSky bzw. Himmel-Shader mit Wolken, Volumennebel ab Hoch, ReflectionProbes je Innenraum, **LightmapGI** für Innenräume (erfordert vorgebaute Szenen, siehe G11) |
| Leistung | Mesh-LOD (automatisch bei importierten/vorgebauten Meshes), Visibility Ranges, Occluder (vorhanden, 124), NPC-LOD, Kachel-Streaming |

## 14. Portierungs- und Grafikphasen

Jede Phase: eigener Commit, Godot-Headless-Tests + `npm test` grün, Messung vorher/nachher, Bildschirmfotos,
Eintrag im Protokoll. Umfang grob: S < 500, M 500–2.000, L 2.000–5.000, XL > 5.000 Zeilen.

| Phase | Inhalt | Grafik-Phase des Auftrags | Umfang |
|---|---|---|---|
| **G0 · Einrichtung** | Godot 4.7.2 installieren (`npm run godot:setup`), bestehende Godot-Tests ausführen, Godot-Leistungsmessung der Ausgangslage, Weltexport erweitern (Siedlung, Wohnungen, Möbel, Figuren, Straßenmöbel), Testfall-Export TS → JSON | – | S |
| **G1 · Rendering-Grundlage** | Environment/Kamera neu abgestimmt (TAA/FSR2, SSAO/SSIL, SSR, Glow, Tonemapping-Vergleich, PSSM, Himmel, Nebel), Grafik-Einstellungen um neue Optionen erweitert | Phase 2 + 7 | M |
| **G2 · Materialbibliothek** | `gfx/materials.gd`: PBR-Materialien (CC0-Texturen, ORM-Karten, VRAM-Kompression), Qualitätsstufen, Rückfall auf prozedurale Texturen | Phase 3 | M |
| **G3 · Spieler und Interaktion** | First Person + Third Person, Interaktion (E/F/Q), Tragen, Hand-Gegenstände, Inventar-Leiste 1–5, Kamera beim Fahren, Spielmodi/Pause | – | M |
| **G4 · Firmengebäude innen** | alle Räume 1:1 (Empfang, Büro, Werkstatt, Netzwerk-Labor, Serverraum, Anbau, Flur, **Keller**), Geräte, Bildschirme, Lager/Kartons, Ausbau-Stufen | Phase 4 (Innenräume) | L |
| **G5a · Oberfläche Welt** | HUD, Hauptmenü/Pause/Einstellungen, Inventar, Karte/GPS, Hinweise, DEV-Konsole (nur DEV) | Phase 7 (Menü) | M |
| **G5b–e · Computer-Oberflächen** | NexOS mit Apps (Tickets, Terminal, Daten-Analyse …), Firmenmenü (Aufträge, Kunden, Personal, Finanzen, Großhandel …), Serverkonsole, Netzwerklabor, PC-Montage, Keller-/Nacht-UI, Charakter-Editor | – | XL |
| **G6 · Stadt und Umgebung** | Straßenraum, Straßenmöbel, **Fassaden-Bausatz**, Schaufenster, Vegetation (Blattkarten, Wind), Paketstation, Kundengrundstücke, Beleuchtung | Phase 4 | L |
| **G7 · Fahrzeuge und Verkehr** | Fahrzeuggenerator (10 Klassen) mit Innenraum, Reifen/Felgen, Lichtern; 3 LOD-Stufen; Fahrmodell gleich `vehicleDrive.ts`; Verkehr gleich `trafficSim.ts` | Phase 5 (Fahrzeuge) | L |
| **G8 · Menschen** | `mannequin.glb` als Skeleton3D + AnimationTree, Kleidungsmeshes, Gesichter/Haare, Körperbau, Gesten; Passanten (`crowd.ts`), Besucher, Personal, NPC-LOD | Phase 5 (NPCs) | L |
| **G9 · Wohnsiedlung und Nacht** | Häuser außen/innen, Bewohner mit Tagesablauf, Einbruch, Geräusche, Wachen, Kameras, Lampe, Nachtsicht-Situationen | Phase 4 | L |
| **G10 · Audio** | Geräusche und Raumklang in Godot (AudioStreamGenerator bzw. kleine CC0-Klänge), gleiche Ereignisse wie heute | – | S |
| **G11 · Performance** | Mesh-LOD, Visibility Ranges, Occluder je Gebäude/Block, NPC-LOD, Kachel-Streaming, Schattenfilter, optional vorgebaute Szenen (Editor-Werkzeug erzeugt `.tscn` → Lightmaps/Occluder backen); Leistungstests aller 6 Szenarien | Phase 6 | M |
| **G12 · Umstellung** ✅ (04.12.2026, Abschnitt 44) | Paritätsliste abarbeiten, Launcher startet Godot-Welt als einziges Fenster, Release-Test, Three.js-Version eine Version lang als Rückfall | – | S |

Reihenfolge: G0 → G1 → G2 → G3 → G4 → G5a → G6 → G7 → G8 → G9 → G10 → G5b–e → G11 → G12. Grafik-Grundlage und
Materialien zuerst, damit alles, was danach portiert wird, gleich im neuen Stil entsteht und nicht zweimal angefasst
wird.

## 15. Leistungsziele und Messung (Godot)

- Ziel: **≥ 60 FPS stabil** in „Hoch“ bei 1920×1080 auf der RTX 5060; „Mittel“ für Mittelklasse-GPUs.
- Szenarien (fester Kamerapfad, `--benchmark` wird erweitert): freie Straße · Gewerbestraße mit vielen Fahrzeugen ·
  30+ Passanten · Wohnsiedlung · Innenraum Büro und Wohnung · Nacht mit vielen Lichtquellen.
- Kennzahlen: Ø-FPS, 1 %-Low, Frame-Zeit CPU/GPU, Draw Calls, Objekte, Grafikspeicher, Ladezeit.
- Vergleichswert ist die Three.js-Ausgangsmessung aus Abschnitt 1.4.

## 16. Paritätsliste (Voraussetzung für G12)

Neues Spiel und bestehender Spielstand laden · Büro komplett begehbar, alle Stationen benutzbar · alle
Computer-Oberflächen · Lager, Großhandel, Lieferungen · PC-Montage, Reparatur, Diagnose · Netzwerklabor,
Serverraum · Personal und Besucher · Fahren, GPS, Kundenbesuch, Laderaum · Verkehr und Passanten · Tag/Nacht ·
Keller-Geschäft, Nachteinbrüche, Wachen, Kameras · Wohnsiedlung, Bewohner, Wohnungseinbruch, Beute, Festnahme ·
Inventar, Schnellzugriff, Paketstation · Datenträger-Analyse · Speichern/Autosave · DEV-Werkzeuge im DEV-Build ·
Release-Test grün.

## 17. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Umfang (~35.000 Zeilen Welt + UI) | strikte Phasen, Parallelbetrieb, Three.js bleibt Release bis zur Parität |
| Doppelte Pflege während der Portierung | Funktions-Stopp in der Three.js-Welt, neue Regeln nur im Kern |
| Abweichendes Verhalten nach der Übertragung | Testfälle aus TypeScript als JSON, Godot rechnet nach |
| Godot-Exportvorlagen unsigniert (Smart App Control) | wie in Phase 11 geprüft: offizielle, byte-gleiche Vorlagen; Rückfall `--runtime=editor` (signiert) |
| GDScript-Leistung bei vielen NPCs/Fahrzeugen | Instanzen/MultiMesh, Rechenlast verteilen (nicht jedes Objekt jeden Frame), bei Bedarf Kernlogik im Kern |
| Grafik-Ehrgeiz vs. 60 FPS | Ausbau nur mit LOD/Visibility Range, Messung je Phase |

## 18. Entscheidungen (24.11.2026)

1. **Oberfläche: U1** – die gesamte Oberfläche wird in Godot nachgebaut (in Stufen; U2 höchstens als DEV-Übergangshilfe).
2. **Godot 4.7.2 installiert** (`npm run godot:setup`, offizieller Download, SHA-512 geprüft, Signatur gültig) unter
   `%USERPROFILE%\Tools\Godot`.
3. **Ansicht:** First Person als Standard, Third Person umschaltbar.
4. **Funktions-Stopp** für die Three.js-Welt während der Portierung; neue Spielregeln nur im Kern.
5. Noch offen: CC0-Assets in größerem Umfang (Poly Haven, ambientCG, Quaternius), Mindest-Hardware.

## 19. G0 – Stand

**Erledigt**
- Godot eingerichtet, Projekt importiert ohne Fehler.
- Bestehende Godot-Tests (headless, ohne Kern): `--worldtest` OK, `--gfxtest` OK, `--traffictest` OK,
  `--gpstest` OK (10), `--visittest` OK (13), `--workshoptest` OK (22) – jeweils 0 Fehler.
- Gegen einen **isolierten Test-Kern** (eigener Datenordner, eigener Port – dein Spielstand in `%APPDATA%` wurde nicht
  berührt): Verbindung OK; `--gpstest` scheitert an der Vorbedingung, weil ein frischer Spielstand keinen
  Außendienstauftrag hat (`world_main.gd:992`, Index auf leere Auftragsliste). Kein Rückschritt, aber der Test braucht
  einen vorbereiteten Test-Spielstand → wird in G0 ergänzt.

**Ausgangsmessung Godot** (`--benchmark`, 1280×720, Voreinstellung Hoch, RTX 5060, VSync 144 Hz):

| Blickpunkt | FPS | schlechtester Frame | Draw Calls | Dreiecke |
|---|---|---|---|---|
| Empfang | 143,0 | 21,4 ms | 281 | 709 k |
| Flur | 144,0 | 9,0 ms | 817 | 726 k |
| Eingang | 142,5 | 23,1 ms | 481 | 718 k |
| Parkplatz | 144,1 | 9,0 ms | 396 | 712 k |
| Straße | 144,0 | 9,0 ms | 375 | 666 k |
| Kreuzung | 144,0 | 8,9 ms | 294 | 665 k |
| Überblick | 144,0 | 9,0 ms | 340 | 307 k |

Aufbau der Welt 172 ms, Grafikspeicher 304 MB. Alle Werte am VSync-Limit → reichlich Reserve. **Aber:** Die
Godot-Welt enthält deutlich weniger als die Three.js-Welt (keine Passanten, keine Siedlung, einfache Kastenautos,
schlichtere Fassaden – siehe `docs/screenshots/godot-ausgangslage/`). Die Werte sind deshalb eine Untergrenze; der
Vergleich zählt erst nach der Portierung. Optisch muss die Portierung den **Detailstand der Three.js-Welt** übernehmen,
nicht den der alten Godot-Welt.

**G0 – Code (abgeschlossen 24.11.2026)**
- **Weltexport erweitert** (`core/world.ts`, `core/exportWorld.ts`): neben `world.json` (unverändert) jetzt
  `godot/data/residential.json` (46 Häuser, 84 Wohnungen, 678 Fenster, 670 Räume, Zäune, Autos, Bäume, Wege, Spielplätze),
  `godot/data/streetscape.json` (638 Möbel, Straßenbäume, 162 Parkautos, 41 Schaufenster, Hintergrundgebäude,
  Fahrzeugmaße) und `godot/data/testcases.json`. `tests/world.test.ts` prüft, dass alle Dateien aktuell sind.
- **Testfälle TS → Godot** (Regel 3): erster Fall Tageszeit (`skyAt`, 96 Zeitpunkte). Die Berechnung liegt in Godot
  jetzt in der eigenen Klasse `scripts/gfx/sky_model.gd` (ohne Szene/Kern, prüfbar); `atmosphere.gd` wendet sie an.
  Neuer Test `npm run godot:logictest` (`scripts/tests/logic_test.gd`).
- **Kern-Tests reproduzierbar:** `npm run godot:coretest` startet je Test einen frischen Entwicklerkern mit eigenem
  Datenordner in `%TEMP%` und Port, legt über die Kern-Schnittstelle Transporter, angenommenen Außendienstauftrag,
  Werkzeug und Ersatzteile an und lässt den Godot-Test dagegen laufen. Der echte Spielstand wird nie berührt.
- **Behoben:** Der Lichterpool der Laternen wurde erst im nächsten 0,4-s-Takt eingeschaltet (Wettlauf im `--gfxtest`);
  jetzt sofort beim Wechsel der Nachtstärke.
- Benchmark-Szenarien „viele NPCs“, „Wohnsiedlung“, „Nacht“ folgen, sobald die Inhalte portiert sind.

**Geprüft:** Typprüfung, `npm test` 210/210; Godot: logictest 4/4, gfxtest, worldtest, traffictest, gps/visit/workshop
ohne Kern und **mit Kern** (`godot:coretest` 3/3) – alle 0 Fehler.

Danach folgt **G1 · Rendering-Grundlage**.

## 20. G1 – Rendering-Grundlage (abgeschlossen 24.11.2026)

**Umgesetzt** (`godot/scripts/world/atmosphere.gd`, `graphics_settings.gd`, `graphics_menu.gd`, neu
`godot/scripts/gfx/sky.gdshader`)

| Bereich | Vorher | Jetzt |
|---|---|---|
| Himmel | ProceduralSky (Farbverlauf) | eigener Himmel-Shader: Verlauf wie Three.js (`pow(y, 0.55)`), Sonnen-/Mondscheibe mit Hof, **prozedurale Wolken** (fbm, Detail je Effektstufe, ziehen mit der Spieluhr, Bedeckung schwankt über den Tag); Umgebungs-Map inkrementell, kein `TIME` (keine Neuberechnung je Frame) |
| Tonemapping | AgX | **ACES** (Bildvergleich Tag/Nacht: ACES kontrastreicher und farbiger, gleicher Look wie das heutige Hauptspiel; AgX flauer). `--tonemap=agx` bleibt für Vergleiche |
| Schatten | 2 Kaskaden 60/110 m, 4 Kaskaden 170/240 m | 2 Kaskaden 60/120 m, **4 Kaskaden 200/300 m**, Kaskaden näher an der Kamera (scharf in der Nähe), Normal-Bias gegen Akne, sanftes Ausblenden |
| Kantenglättung | an „Effekte“ gekoppelt (FXAA/MSAA), TAA aus | eigene Option: Aus/FXAA/**SMAA**/**TAA**/MSAA 2×/4×; TAA + Auflösung < 100 % → **FSR 2.2**; Debanding |
| Reflexionen | SSR an „Effekte“ gekoppelt | eigene Option: Einfach (Himmel/Umgebung) / Hoch (SSR 32 Schritte) / Ultra (SSR 64) |
| Texturfilterung | projektweit 8× | **je Texturstufe 2×/8×/16×** (Viewport) |
| Glow | additiv | weiches Licht (Softlight) über mehrere Stufen – nur Laternen, Fenster, Scheinwerfer leuchten |
| Dunst | Tiefennebel | zusätzlich Bodendunst mit Höhenabfall und Sonnenstreuung |
| Nacht | Himmelslicht wie im Modell | Himmels-Grundlicht nachts auf 45 % – Fassaden nicht mehr gleichmäßig hell, Laternen und Fenster tragen das Bild |
| Anzeige | – | **VSync** (an/aus/adaptiv), **FPS-Begrenzung** (30/60/120/144), **FPS-Anzeige** (Statuszeile); gehören nicht zur Voreinstellung |
| Grafikmenü | eine Liste, oben links an der Bildmitte verankert (ragte mit mehr Optionen aus dem Bild, lag unter der Minikarte) | zentriert, eigene Ebene über HUD/Karte, zwei Spalten „Qualität“ / „Anzeige“, lesbare Werte (TAA, MSAA 2× …), Erklärung je Option als Tooltip |

Ältere `grafik.cfg` laden weiter (neue Optionen erhalten die Werte der gespeicherten Voreinstellung).
`--vsync=aus` als Startparameter für Leistungsmessungen.

**Geprüft und bewusst nicht übernommen**
- **Automatische Belichtung:** hellte die Nacht stark auf (Fassaden lila-hell) und überbelichtete Innenräume tagsüber;
  auch mit begrenzter Empfindlichkeit kein sichtbarer Mehrwert → entfernt (Regel „keine unnötigen Effekte“). Der
  Übergang Innen/Außen wird später über Licht/Materialien (G2/G4) gelöst.
- **SDFGI/VoxelGI:** für die zur Laufzeit gebaute Welt zu teuer bzw. nicht backbar; Innenräume bekommen in G11
  ReflectionProbes/LightmapGI.
- **NPC-Dichte und Vegetationsqualität** im Menü: kommen mit G8 bzw. G6, wenn es Passanten und neue Vegetation gibt –
  vorher wären es wirkungslose Platzhalter.

**Messung** (1280×720, RTX 5060, `--benchmark`, ungebremst mit `--vsync=aus`; FPS je Blickpunkt, schlechtester Frame)

| Stufe | Tag | Nacht | Grafikspeicher |
|---|---|---|---|
| Niedrig | 817–1.223 FPS (≤ 6,3 ms) | 740–1.070 FPS (≤ 3,6 ms) | 183 MB |
| Hoch | 402–606 FPS (≤ 12,3 ms*) | 415–575 FPS (≤ 10,4 ms*) | 284 MB |
| Ultra | 385–527 FPS (≤ 5,0 ms) | 370–488 FPS (≤ 8,5 ms) | 391 MB |

\* Einzelne Ausreißer beim ersten Bild eines Blickpunkts (Shader-Kompilierung). Mit VSync liegen alle Stufen und
Blickpunkte am Limit (144 FPS). Draw Calls Hoch: 241–777 (vorher 281–817). Ein ungebremster Vorher-Wert ist nicht
messbar, weil der alte Stand keinen VSync-Schalter hatte; mit VSync waren vorher wie nachher alle Werte am Limit.
Das 60-FPS-Ziel hat auf dieser Hardware große Reserve – sie ist für G2–G9 (Materialien, Details, NPCs) eingeplant.

Bilder: `docs/screenshots/godot-g1/tag/` (inkl. `grafikmenue.png`) und `.../nacht/` – Vergleich mit
`docs/screenshots/godot-ausgangslage/`.

**Tests:** `--gfxtest` erweitert auf 29 Prüfungen (Kaskaden, TAA/FSR 2.2, SMAA, MSAA, SSR-Stufen, Anzeige-Optionen,
Himmel-Shader, Tonemapping); worldtest, traffictest, gps/visit/workshop (ohne und mit Kern), logictest – alle 0 Fehler.

Als Nächstes: **G2 · Materialbibliothek** (PBR-Materialien, CC0-Texturen – dafür ist die offene Asset-Freigabe nötig;
ohne Freigabe werden die Materialien prozedural verbessert).

## 21. G2 – Materialbibliothek (abgeschlossen 24.11.2026)

**Umgesetzt**
- **18 fotobasierte PBR-Textursätze** (Farbe, Normalkarte, Rauheit; 1K) von **Poly Haven, CC0** in
  `godot/assets/textures/` – Herkunft und Verwendung in `godot/assets/textures/LIZENZEN.txt`. Download über die
  offizielle Schnittstelle, jede Datei per MD5 geprüft. Import als **GPU-komprimierte Texturen** (S3TC/BPTC) mit
  Mipmaps, Normalkarten mit eigener Normal-Kompression (`.import`-Dateien im Repository).
- **`godot/scripts/gfx/material_library.gd`** (neu, modular): Oberfläche → Textursatz, Kachelgröße in Metern, Tönung
  und Farbmodus. Projektion wie bisher über Welt-Triplanar-Mapping (die Geometrie hat keine UVs).
  - *photo*: Fotofarbe × Tönung (Laminat, Holz, Asphalt, Dachziegel, Außenputz, Beschichtung, Rinde, Stoff)
  - *neutral*: farbneutrale Variante mit Foto-Struktur, Farbe von uns (Rasen, Teppich grau/blau, Pflaster,
    Doppelboden) – erzeugt vom Werkzeug `godot/scripts/tools/neutralize_textures.gd` (wiederholbar)
  - *flat*: nur Putzrelief und matte Rauheit, einheitliche Farbe (Innenwände, Serverraum, Decken – gestrichene Wände
    sind in echt einfarbig)
  - *macro*: zweite, großflächige Helligkeitsvariation (24–38 m) auf Rasen, Straße, Gehweg, Pflaster – bricht das
    sichtbare Kachelmuster aus der Entfernung auf (Detail-Ebene über eine zweite Weltprojektion, kein Draw Call mehr)
- **`WorldKit.make_material`** fragt zuerst die Bibliothek; die prozeduralen Rauschtexturen bleiben vollständig als
  **Rückfall** (fehlende Dateien oder `--pbr=aus`) – kein leeres oder magentafarbenes Material möglich.
- Grafikoption „Texturen“ wirkt auf die neuen Materialien (Normalkarten an/aus, Mipmap-Bias, Anisotropie).

**Bei der Prüfung korrigiert**
| Problem (Bildvergleich) | Ursache | Lösung |
|---|---|---|
| Rasen aus der Entfernung sandfarben | Satz „leafy_grass“ ist Laub auf Gras (Mittelwert braun) | „sparse_grass“ farbneutral + Grüntönung |
| Gehweg rosa | „square_concrete_pavers“ bräunlich | „large_square_pattern_01“ (graue Platten, Gras in Fugen) |
| Werkstattboden grün | „painted_concrete“ ist grün gestrichen | „painted_concrete_02“ (glatt, grau) |
| Innenwände wie fleckiger Rohbeton | Fotofarbe des Putzes | Modus *flat* (Relief ohne Farbtextur) |
| Decke dunkel, glänzend | Rauheitskarte des Putzes | feste matte Rauheit 0,95, Relief 0,3 |
| Kachelmuster auf großen Rasenflächen | 2,5-m-Textur wiederholt sich | Makro-Variation 38 m |
| Alles halb so hell nach Makro-Variation | Godots Multiplizieren rechnet ohne Faktor 2 | Wertebereich 0,8–1,0 |

**Messung** (1280×720, RTX 5060, `--vsync=aus`, 11:00 Uhr; Vergleich `--pbr=aus` = Stand G1)

| Stufe | FPS je Blickpunkt | Grafikspeicher | Aufbau der Welt |
|---|---|---|---|
| Niedrig | 868–1.224 | 221 MB | 297 ms |
| Hoch | 406–522 (G1-Stand: 434–613) | 322 MB (284) | 295 ms (162) |
| Ultra | 363–458 | 429 MB (391) | 299 ms |

Kosten der Materialien: ~10–15 % Bildrate in „Hoch“ bei weiterhin > 400 FPS, +38 MB Grafikspeicher, +0,13 s
Ladezeit (Texturen laden). Download-/Repository-Zuwachs: 40 MB (58 JPEG inkl. 4 neutraler Varianten).

Bilder: `docs/screenshots/godot-g2/vorher/` (`--pbr=aus`), `.../nachher/`, `.../nacht/`.

**Tests:** `--gfxtest` um 6 Prüfungen erweitert (alle Sätze vorhanden, PBR-Karten je Oberfläche, gestrichene Wand
ohne Farbtextur, Rückfall ohne Bibliothek, Normalkarten folgen der Texturstufe); worldtest, traffictest,
gps/visit/workshop mit und ohne Kern, logictest – alle 0 Fehler.

**Noch nicht abgedeckt (bewusst, folgt in späteren Phasen):** Stadtfassaden (Fensterraster-Atlas) und Hallen → G6
Fassaden-Bausatz; Hecken/Laub → G6 Vegetation mit Blattkarten; Fahrzeuglack → G7; 2K-Texturen für Ultra nach Bedarf
in G11.

Als Nächstes: **G3 · Spieler und Interaktion** (First Person als Standard, Third Person umschaltbar).

## 22. G3 – Spieler und Interaktion (abgeschlossen 24.11.2026)

**Umgesetzt** (`godot/scripts/world/player.gd` umgebaut, neu `godot/scripts/world/hand_items.gd`)
- **Ich-Perspektive als Standard** (wie das Hauptspiel), **V** schaltet auf Third Person um (Mausrad: Abstand).
  In der Ich-Perspektive ist die eigene Figur nur als Schatten sichtbar; Fadenkreuz in der Bildmitte.
- **Bewegung wie `src/player/PlayerController.ts`:** Gehen 3,0 m/s, Rennen 5,4 m/s, weiches Beschleunigen (in der
  Luft weniger Kontrolle), Sprung 5,2 m/s bei Schwerkraft 18, Augenhöhe 1,65 m, Blick ±86°, Pfeiltasten wie WASD,
  **Kopfwippen** beim Gehen.
- **Einstellungen aus dem Spielstand** (`settings`, vom Kern synchronisiert): Mausempfindlichkeit, Y-Invertierung,
  Sichtfeld (60–100°), Kopfwippen – dieselben Werte wie im Hauptspiel.
- **Zielen in der Ich-Perspektive:** Ziel ist, was in Blickrichtung liegt (waagerecht genau, in der Höhe großzügig, damit
  Kartons am Boden ohne steilen Blick greifbar sind), **nicht durch Wände** (Sichtstrahl). Third Person wie bisher.
  Getragene Kartons schweben vor der Kamera unten im Bild.
- **Schnellzugriffsleiste 1–5** unten in der Mitte (Name, Anzahl, Seltenheitsfarbe, Auswahl, „an“ bei Lampe), Tasten
  1–5 wählen, **R** benutzt (Lampe an/aus, Energydrink, Geldbörse …, Stadtplan öffnet die Karte), **Q** legt ab.
  Abgelegte Gegenstände liegen als Päckchen mit Leuchtstreifen in der Seltenheitsfarbe in der Welt, **E** hebt auf.
  **Lampe:** Lichtkegel aus der Blickrichtung (Taschenlampe rechts, Kopflampe rot an der Stirn), aus während der Fahrt.
  Laufgeschwindigkeit nach Last (> 75 % der Tragfähigkeit: 90 %) und Energydrink (× 1,12) wie im Hauptspiel.
  Alle Regeln bleiben im Kern (`inventory/inventory.selectHotbar|useItem|dropItem|pickUpDropped|assignHotbar`).
- **Daten:** `npm run world:export` schreibt zusätzlich `godot/data/items.json` (Gegenstände, Seltenheitsfarben).
- Hilfezeile zweizeilig mit den neuen Tasten.
- **Nachbesserung G2:** Die Firmenfassade wirkte mit der Putz-Fototextur fleckig (im G2-Bild `nachher/eingang.png`
  zu sehen) → jetzt einfarbig mit Putzrelief wie die Innenwände (Modus *flat*).

**Noch nicht Teil von G3** (Plan): Inventarfenster (I) und Pausenmenü → G5a; Fahrzeugkamera bleibt die bisherige
Verfolgerkamera (Ich-Perspektive im Fahrzeug folgt mit G7).

**Tests**
- Neu **`--playertest`** (22 Prüfungen): Ansicht Standard/Umschalten/Schatten/Fadenkreuz, Einstellungen, Gehgeschwindigkeit
  3,00 m/s, Kopfwippen, Zielen (vorn ja, seitlich nein, hinter Wand nein), Tragen vor der Kamera, Schnellzugriff
  (Anzeige, Taste 2, R, Lampe, Lampe aus beim Fahren, Q, Ablegen sichtbar/anvisierbar, E aufheben, verschwindet),
  Laufgeschwindigkeit bei Last.
- Neu **`--inventorytest`** gegen den echten Kern (in `npm run godot:coretest`; das Testskript legt eine Taschenlampe ins
  Inventar): Platz 1 belegen, wählen, Lampe an/aus, ablegen, wieder aufheben – Zustand jeweils aus dem Kern.
- Unverändert grün: worldtest, gfxtest, traffictest, gps/visit/workshop (ohne und mit Kern), logictest,
  `npm test` 210/210, Typprüfung. Bestehende Testschritte wurden nicht geändert: Drei schlugen mit dem ersten Entwurf des Zielens fehl
  (Karton am Boden, Fahrertür, Arbeitsbank) – das Zielen wurde daraufhin so ausgelegt, dass „hinschauen“ genügt.

**Messung** (Hoch, 1280×720, `--vsync=aus`): 399–527 FPS je Blickpunkt (G2: 406–522) – keine messbaren Kosten.

Bilder: `docs/screenshots/godot-g3/ich.png` (Ich-Perspektive mit Fadenkreuz und Schnellzugriff), `figur.png`
(Third Person), `eingang.png` (Fassade nach der Nachbesserung).

Als Nächstes: **G4 · Firmengebäude innen** (alle Räume 1:1 wie im Hauptspiel).

## 23. G4 – Firmengebäude innen (abgeschlossen 24.11.2026)

**Abweichung vom Plan (begründet):** Statt die Einrichtung (~6.000 Zeilen Raum-/Möbelcode in `src/world/rooms`,
`src/world/props`) von Hand nach GDScript zu übertragen, wird das **vom Hauptspiel gebaute Ergebnis als glTF
exportiert**. Vorteile: exakt 1:1 (jede Theke, jedes Rack, jedes Kabel, jedes Schild), wiederholbar, als vorgebaute
Szene später backbar (Lightmaps/Occluder in G11). Regel 2 („Daten nur aus TypeScript“) bleibt erfüllt – der Export
entsteht aus dem TypeScript-Code. Nach der Umstellung (G12) wird die Datei zum gepflegten Asset.

**Umfang G4: Stammgebäude** (Empfang, Netzwerk-Labor, Serverraum, Flur, Hauptbüro, PC-Werkstatt). Bewusst **nicht**:
- **Anbau** (x > 24): Ausstattung hängt im Hauptspiel vom Spielstand ab (Stellplatz-Markierungen, gekaufte Möbel,
  Mietschilder) → **G4b** mit eigener Logik in Godot. Bis dahin bleibt Godots vereinfachte Anbau-Möblierung.
- **Keller:** Hülle, Monitore, Rechner, Regale hängen vom Nachtgeschäft ab → **G9**.
- Bedienpunkte (Empfangs-PC, Labor, Racks, PC-Montage …) öffnen Oberflächen → kommen mit **G5**; ihre Positionen und
  Texte liegen schon in `godot/data/firmengebaeude.json` (30 Stück).

**Umgesetzt**
- **Hauptspiel (nur DEV):** `src/dev/exportInterior.ts` + DEV-Befehl **`export-innenraum`** (Entwicklungsserver mit
  `?nobatch`) schreibt über den Speicher-Endpunkt `vite.godot-export-plugin.ts` (nur Entwicklungsserver, nur
  127.0.0.1, nur zwei feste Dateinamen):
  - `godot/assets/models/firmengebaeude.glb` (6,0 MB; 354 Objekte, 2.568 Meshes, eingebettete Texturen → beim Import
    69 PNG)
  - `godot/data/firmengebaeude.json` (11 Raumlichter, 39 Kollisionsflächen, 30 Bedienpunkte)
  Rohbau (Wände, Türen, Böden, Decken, Fassade), Figuren und bewegliche Gegenstände werden ausgelassen. Dafür sind
  Böden/Decken jetzt mit `userData.structure` gekennzeichnet (`src/world/structure.ts`), und `InteractionSystem` hat
  `list()`. Verhalten des Hauptspiels unverändert; der Release-Build enthält keinen Exportcode (geprüft).
- **Godot:** `godot/scripts/world/company_interior.gd` lädt das Modell und fasst **2.568 Teile je Material zu 112
  Meshes** zusammen (native Array-Transformation), setzt die Raumlichter (Stärke × 0,11, Abfall wie im Hauptspiel,
  am Bild abgeglichen) und die Möbel-Kollision (Quader 2 m hoch aus den 2D-Flächen). Für die Stammräume entfallen
  Godots eigene Leuchten (keine doppelten Lichter). Ohne Export bzw. mit `--interior=godot` bleibt die bisherige
  vereinfachte Einrichtung (`interior.gd`, jetzt aufgeteilt in Stamm/Anbau).
- Die Einrichtung wirft **keinen Sonnenschatten** (Innen beleuchten die Raumlichter, Kontaktschatten liefert SSAO;
  Bildvergleich ohne Unterschied): Draw Calls Empfang 491 → 280, Eingang 843 → 503, Flur 1.163 → 900. Zum Vergleich:
  `--interior-shadows`.

**Messung** (Hoch, 1280×720, `--vsync=aus`)

| Blickpunkt | G3 (vereinfachte Einrichtung) | G4 (Einrichtung des Hauptspiels) |
|---|---|---|
| Empfang | 479 FPS · 241 DC | 379 FPS · 280 DC |
| Flur | 399 FPS · 741 DC | 309 FPS · 900 DC |
| Eingang | 504 FPS · 366 DC | 432 FPS · 503 DC |
| Straße | 513 FPS | 460 FPS |

Aufbau der Welt im Fenster ~1,4 s (G3: 0,3 s) – Texturen laden und Zusammenfassen beim Start. Vorgebaute Szene
(einmal beim Export zusammenfassen) ist in **G11** eingeplant. Grafikspeicher 389 MB (G3: 322).

**Tests**
- `--worldtest` erweitert: Einrichtung geladen und zusammengefasst, Möbel blockieren wie im Hauptspiel, keine
  doppelten Lichter; mit `--interior=godot` Rückfall auf die vereinfachte Einrichtung.
- **Angepasst:** Der Schritt „Außenwand West blockiert“ prüfte bei z = 3,5 – dort steht im Hauptspiel ein Möbelstück
  an der Wand. Prüfpunkt auf die freie Wandstelle z = 5,4 verlegt (Ziel des Tests unverändert: die Außenwand).
- Alle Godot-Tests mit und ohne Kern grün, `npm test` 210/210, Typprüfung beider Projekte, Produktions-Build.

Bilder: `docs/screenshots/godot-g4/tag/` und `.../nacht/` (Empfang, Flur mit Blick ins Büro, Eingang).

Als Nächstes: **G5a · Oberfläche Welt** (HUD, Hauptmenü/Pause/Einstellungen, Inventarfenster, Karte) – oder vorher
**G4b · Anbau-Ausstattung** nach Spielstand.

## 24. G6a – Vegetation (abgeschlossen 25.11.2026)

Auftrag: Bäume, Büsche, Hecken und Grünflächen der Godot-Welt wirkten wie ein Low-Poly-Prototyp (Baum = Zylinder +
Kugel, Hecke = grüner Quader, Rasen = einfarbige Textur). Ziel „Balanced“: deutlich natürlicher, ohne unnötige
Leistungskosten. Vorgezogener Teil von **G6** (Stadt und Umgebung); Architektur, Straßen, Gebäude, Gelände,
Spiellogik, NPC- und Verkehrssysteme sind unverändert.

**Ersetzt (an denselben Orten wie bisher bzw. wie im Hauptspiel)**
- **375 Bäume**: 206 aus `world.json` (Blöcke, Parks) + 169 Straßenbäume aus `streetscape.json` (bisher in Godot gar
  nicht vorhanden) mit Baumscheibe (Rindenmulch, Metallrahmen). Art je Bezirk gewichtet: Linde, Ahorn, Kastanie,
  Birke, Fichte, junger Straßenbaum.
- **126 Hecken**: 6 Firmenhecken + 120 Vorgartenhecken (`frontHedges`, bisher in Godot nicht vorhanden). Arten
  Liguster, Hainbuche, Eibe, Buchs (niedrige Hecken).
- **36 Pflanzkübel** des Straßenraums (bisher nicht vorhanden) mit Bepflanzung.

**Ergänzt (deterministisch aus den Weltdaten abgeleitet, fester Zufallssamen je Ort)**
- Strauchgruppen und Farne unter Bäumen in den 3 Parks, **8 Blumenbeete** an Parkwegen (Mulch, Steinkante, Reihen
  hoch → niedrig)
- Ziersträucher an Gebäudeseiten (nicht an der Straßenfront), zusammen **1.165 Sträucher** in 6 Arten
  (Buchskugel, Zierstrauch, Blühstrauch weiß/rot/gelb, Ziergras, Farn, Lavendel)
- **100 Pflanztöpfe**: je 2 an jedem Schaufenster (41), an jedem Kundeneingang (8) und am Firmeneingang
- Gras: einzelne Halme, Wildkräuter, Blumen (Gänseblümchen, gelbe Blüten, Tulpen, Lavendel), Efeu/Bodendecker und
  Farn im Schatten der Bäume

**Technik** (`godot/scripts/vegetation/`)
| Datei | Aufgabe |
|---|---|
| `veg_textures.gd` | zeichnet die Texturen prozedural: Blattkarten-Atlas 2048 × 1536 (12 Zellen: Laubzweige groß/klein, Nadeln, Heckenzweig, 4 Blumenarten, Efeu, Ziergras, Farn, Wildkräuter), nahtloses Heckenlaub, Birkenrinde. Als PNG im Repository (GPU-komprimiert, Mipmaps); `scripts/tools/make_vegetation_textures.gd` erzeugt sie neu (≈ 6 s). Keine fremden Dateien. |
| `tree_factory.gd` | Baumgerüst: Stamm mit Wurzelanlauf, Hauptäste im Goldenen Winkel, 3 Astordnungen, Blattkarten an den Zweigen; Fichte mit Astquirlen. Kugelförmige Normalen + Verdeckung aus der Kronenlage. LOD 0 ≤ 3.800 Dreiecke, LOD 1 ohne feinste Zweige/halbe Karten, LOD 2 Hauptäste + wenige große Karten. |
| `plant_factory.gd` | Hecken (abgerundeter, verrauschter Laubkörper + herausragende Blattkarten), Sträucher, Beete, Grasbüschel (8 Halme à 3 Dreiecke), Kleinpflanzen-Karte |
| `vegetation.gd` | Platzierung, Rasen-/Schattenmaske (0,5 m bzw. 1 m je Pixel), LOD-Steuerung, Kollision, Qualitätsstufen |
| `foliage.gdshader` | Laub: Alpha-Scissor mit Mip-Ausgleich, Transluzenz, Wind (Schwanken + Flattern + Böen), Variation je Objekt |
| `bark.gdshader` | Rinde mit UV/Tangenten aus dem Generator (Fototextur CC0 bzw. Birkenrinde) |
| `hedge_core.gdshader` | Laubkörper triplanar, unten dunkler |
| `grass.gdshader`, `small_plants.gdshader` | mitwandernde Raster um die Kamera (1 Draw Call je Raster), Maske blendet Wege/Gebäude aus, kürzere Halme am Rand, Gruppen per Rauschen |
| `ground.gdshader` | Rasenboden: zwei gedrehte Projektionen gegen Kachelmuster, satte/trockene Bereiche, schmaler Erdrand an Wegen, Laubstreu unter Bäumen |

- **LOD/Instancing:** LOD 0/1 je Baum als Einzelobjekt mit Sichtweiten-Überblendung (Dither); LOD 2 und alle
  Sträucher als **MultiMesh in Kacheln** (192 m bzw. 96 m), damit Sichtkegel und Sichtweite ganze Kacheln aussondern.
  Hecken: Laubkörper bis zur Sichtweite, Blattkarten nur nah.
- **Kollision vereinfacht:** Stamm = Zylinder, Hecke = Quader (Firmenhecken unverändert), große Sträucher = Zylinder,
  Kübel/Töpfe = Quader. Gras, Blumen, kleine Sträucher ohne Kollision.
- **Wind:** globale Shader-Parameter `veg_wind` / `veg_view_pos` (in `project.godot`).
- **Grafikoption „Vegetation“** (Niedrig/Mittel/Hoch/Ultra, folgt der Voreinstellung): Grasradius 12/20/28/40 m,
  Wildpflanzen aus/ab Mittel, LOD-0-Grenze 25/35/50/75 m, LOD-1-Grenze 80/110/150/210 m, Heckenkarten bis
  25/40/60/90 m, Sträucher bis 60/90/130/180 m, Pflanzenschatten ab Mittel, Schatten ferner Bäume nur Ultra.
- Aufbau der Vegetation ≈ 0,5 s (headless).

**Messung** (1280×720, `--vsync=aus`, 11:00 Uhr – **dieser PC: AMD Radeon integriert**, nicht die RTX 5060 der
früheren Messungen; die Werte schwanken auf der iGPU um ± 15 %)

| Blickpunkt | Mittel vorher | Mittel nachher | Hoch vorher | Hoch nachher |
|---|---|---|---|---|
| Empfang | 30,5 FPS · 214 DC | 28,5–31,2 · 348–374 | 18,4 · 280 | 13,8–14,8 · 571–594 |
| Eingang | 32,7 · 375 | 31,6–34,0 · 497–523 | 20,0 · 503 | 18,0–19,3 · 752–773 |
| Parkplatz | 34,6 · 363 | 27,4–30,0 · 595–608 | 16,2 · 534 | 16,0–18,4 · 943–960 |
| Straße | 39,6 · 250 | 28,5–32,9 · 668–712 | 19,7 · 406 | 16,7–19,9 · 1.171–1.245 |
| Kreuzung | 36,9 · 193 | 33,4–36,0 · 530–533 | 19,7 · 332 | 19,5–22,0 · 977–1.004 |
| Überblick | 39,1 · 442 | 39,7–41,9 · 688–698 | 15,2 · 463 | 25,6–30,4 · 953–1.030 |

Grafikspeicher +46 MB (Mittel 356 → 402 MB), Weltaufbau im Fenster +0,5–0,7 s. Ein erster Stand ohne Kacheln
kostete 35–45 % Bildrate (≈ 3 Mio. zusätzliche Dreiecke durch nicht ausgesonderte MultiMeshes und Schattenpässe) –
behoben durch Kacheln, Halme mit 3 statt 5 Dreiecken, keine Schatten ferner Bäume, kürzere LOD-0-Grenzen.
Die Draw Calls steigen (Bäume/Hecken als Einzelobjekte); Zusammenfassen zu vorgebauten Szenen folgt in **G11**.

**Tests:** `--vegtest` (neu, `npm run godot:vegtest`): alle Bäume und Hecken der Daten ersetzt, ≥ 5 Arten, ≥ 12
verschiedene Baum-Meshes, LOD 0 < 8.000 Dreiecke, keine Kugel-/Zylinderbäume oder Heckenquader mehr, LOD-Grenzen und
Grasraster je Stufe, Rasenboden-Shader, Rasenmaske (Straße/Parkweg frei, Park bewachsen), Stamm-Kollision,
Firmeneingang trotz Töpfen begehbar. worldtest, gfxtest (Grafikmenü mit neuer Option), playertest, traffictest,
logictest ohne Kern und gps/visit/workshop/inventorytest **mit Kern** – alle 0 Fehler.

Bilder: `docs/screenshots/godot-g6a/vorher/` und `.../nachher/` (Hoch, 11:00 Uhr; `--vegshots=ORDNER`).

**Bewusst nicht Teil von G6a:** Wohnsiedlung „Rosenhang“ (Gärten, 85 Heckenzäune, 65 Bäume) – die Siedlung ist in
Godot noch nicht gebaut (G9); `vegetation.gd`/`plant_factory.gd` sind dafür wiederverwendbar. Gras weiter als der
Grasradius bleibt Bodentextur.

## 25. G5a – Oberfläche der Welt (abgeschlossen 25.11.2026)

Ziel: alles, was man **in der Welt** braucht, in Godot statt als Text-Overlay – im Aussehen des Hauptspiels
(`src/ui/styles.css`: dunkle Karten, Akzent #3b8cff, Tastenkappen). Computer-Oberflächen (NexOS, Firmenmenü,
Serverkonsole …) folgen mit **G5b–e**.

**Umgesetzt** (`godot/scripts/ui/`)
| Datei | Inhalt (Vorbild im Hauptspiel) |
|---|---|
| `ui_style.gd` | gemeinsames Theme und Bausteine (Karten, Schaltflächen primär/Gefahr/dezent, Schieberegler, Schalter, Tastenkappen), Wochentag/Spielzeit/kg-Format |
| `game_hud.gd` | HUD (`HUD.ts`): Firmenkarte mit Kapital, Reputation, Stufe, XP-Balken · Uhr, Wochentag, Tag, Ort · **aktuelles Ziel** (erste offene Mission, `godot/data/missions.json`) · **Besucher am Empfang** (`reception/visitors.visitorStatus`, alle 2 s) · Navigation/Fahrzeug · Meldungen mit Art (Info/Erfolg/Warnung/Fehler, 4,2 s, max. 5) · Raumbanner · Steuerungshilfe je Lage (zu Fuß/Fahren/Dialog, **H**) · Leistungsanzeige |
| `game_menu.gd` | Hauptmenü beim Start (Fortsetzen · **Neues Spiel** mit Rückfrage · Einstellungen · Grafik · Steuerung · Beenden), Pause mit **Esc** (Weiterspielen · Speichern · Einstellungen · Grafik · Steuerung · Speichern & Hauptmenü · Spiel beenden), Einstellungen, Steuerung, Bestätigungsdialog (`Menus.ts`) |
| `inventory_window.gd` | Inventarfenster **I** (`InventoryUI.ts`): Kategorien mit Anzahl, Raster 30 Plätze, Schnellzugriff 1–5 per **Drag & Drop** (Rechtsklick leert), Doppelklick benutzt, Details mit Icon/Seltenheit/Beschreibung/Status/Gewicht/Zustand/Verkaufspreis, Benutzen/Ablegen/Verkaufen, Last-Balken mit Tragfähigkeit. Regeln bleiben im Kern (`inventory/inventory.*`) |
| `dev_console.gd` | DEV-Konsole **F8** (`DevTools.ts`): hilfe, geld, stufe, xp, ruf, item(s), inv, fahrzeug, zeit, god, tp/ziele, pos, flug, fps, speichern, status, leeren; Verlauf mit ↑/↓ |

- **Stadtplan (M):** Linksklick setzt ein eigenes Ziel („Markierter Punkt“, Route über das Straßennetz), Leiste mit
  Ziel, „Route neu berechnen“, „Ziel löschen“, „Schließen“; Ausrichtung wie im Hauptspiel (Norden oben, −X rechts).
  Das Firmenhandy im Inventar öffnet ihn ebenfalls.
- **Fenster-Logik** (`world_main.gd`): Ein offenes Fenster gibt die Maus frei, hält die Figur an und stoppt die Spieluhr;
  **Esc** schließt immer das oberste Fenster (Konsole → Grafik → Inventar → Stadtplan → Untermenü), sonst Pause.
- **Gegenstands-Icons:** die SVG-Icons des Hauptspiels (`itemIcons.ts`, jetzt auch als reiner Text `itemIconSvg`)
  werden mit `npm run world:export` nach `godot/assets/icons/items/` geschrieben (28 Stück); `items.json` enthält
  zusätzlich Rastergröße, Grundtragfähigkeit und Kategorien.

**Kern (kleine, getestete Ergänzungen)**
- `core.newGame("neues-spiel")`: nur mit Bestätigungswort; speichert vorher (alter Stand bleibt als
  `slot-1.json.bak1 …`), legt ein neues Spiel an, Figur am Firmeneingang, Snapshot an alle Clients.
- `core.setTimeScale(1|2|4)`: Spieltempo für die Uhr des Kerns.
- `welcome`/`snapshot` tragen `flavor` (`dev`/`release`) – die DEV-Konsole gibt es nur bei `dev` (dort sind auch nur
  die Entwicklerfunktionen freigegeben) oder mit `--dev` (nur lokale Befehle). Schema `protocol.schema.json` ergänzt.

**Befund und Entscheidung: Einstellungen gehören nicht zum Spielstand.** Der Kern lehnte `core.applyState({settings})`
ab – richtig so: wie im Hauptspiel (IndexedDB je Gerät) sind Maus, Sichtfeld, Kopfbewegung, Lautstärke je PC. Godot
speichert sie in `user://einstellungen.cfg` (neben `grafik.cfg`); die Leistungsanzeige ist die Option „FPS-Anzeige“ des
Grafikmenüs. Damit war auch die G3-Annahme „Einstellungen aus `CoreClient.state.settings`“ wirkungslos – korrigiert.

**Befund: Patches enthalten immer alle Teilbereiche.** `StateTracker.diff` vergleicht Objektverweise, `snapshot()`
erzeugt aber stets eine tiefe Kopie – jeder Patch trägt daher den ganzen Zustand. Das Inventarfenster baut sich
deshalb nur bei echter Inhaltsänderung neu auf (sonst Schleife aus Abfrage → Patch → Neuaufbau). Die Patchgröße selbst
ist ein eigener Punkt für **G11 · Performance** (Kern: Vergleich je Teilbereich).

**Bewusst nicht Teil von G5a:** Charakter anpassen (Pause im Hauptspiel) → G5e; Firmenmenü (Tab) → G5c; Spielstand
exportieren/importieren aus Godot (heute über die Oberfläche/HTTP) → bei G12 mit dem Launcher; Lautstärke wirkt auf
den Godot-Master-Bus, Raumklang erst mit G10 (Audio).

**Tests**
- `--uitest` (neu, `npm run godot:uitest`, 35 Prüfungen ohne Kern): HUD ohne/mit Zustand, aktuelles Ziel, Meldungen,
  Raumbanner, H, Esc-Kette (Pause, Einstellungen zurück, Inventar, Stadtplan), Sichtfeld sofort, Leistungsanzeige,
  „Neues Spiel“ ohne Kern gesperrt + Rückfrage, Inventar (30 Plätze, Details, SVG-Icons, Schnellzugriff, Kategorien,
  Last), Stadtplan Bildschirm↔Welt exakt, Klick-Ziel mit Route, Ziel löschen, DEV-Konsole (Verfügbarkeit, pos, tp,
  Kernbefehle nur mit DEV-Kern, hilfe).
- `uicoretest` (neu, in `npm run godot:coretest`, mit echtem DEV-Kern): HUD-Kapital vom Kern, Besucherabfrage,
  Sichtfeld, **Spieltempo ×2 in der Uhr des Kerns**, Tragfähigkeit und Benutzen-Bezeichnung vom Kern, Schnellzugriff
  per Kernaufruf → Fenster aktualisiert, Konsole `geld`/`zeit`, **Neues Spiel aus dem Hauptmenü** → Tag 1, Figur am
  Firmeneingang, Menü geschlossen.
- `tests/core.test.ts`: `core.newGame` ohne Bestätigung abgelehnt, mit Bestätigung neuer Stand an alle Clients, alter
  Stand in `.bak1`, `flavor` im Snapshot, `core.setTimeScale` (3 abgelehnt, 2 übernommen); alle Kernnachrichten
  schemakonform. `npm test` 210/210.
- Alle bisherigen Godot-Tests ohne Kern (world, gfx, visit, gps, workshop, traffic, player, veg, logic) und mit Kern
  (gps, visit, workshop, inventory) grün; Typprüfung beider Projekte.

Bilder: `docs/screenshots/godot-g5a/` (HUD, Hauptmenü, Pause, Einstellungen, Steuerung, Inventar, Stadtplan,
Konsole; `--uishots=ORDNER --dev`).

Als Nächstes laut Reihenfolge: **G6 · Stadt und Umgebung** (Fassaden-Bausatz, Straßenmöbel, Schaufenster – die
Vegetation ist mit G6a schon erledigt).

## 26. G6 – Stadt und Straßenraum (abgeschlossen 25.11.2026)

Ausgangslage: Stadtgebäude waren Quader mit gemalter Fenstertextur; Schaufenster, Straßenmöbel, Rinnsteine,
Schachtdeckel, Parkplätze, Hintergrundbebauung und Paketstation fehlten in Godot ganz (im Hauptspiel liefert sie
`src/world/rooms/streetscape.ts`, die Daten lagen schon in `godot/data/streetscape.json`). Vegetation: siehe G6a.

**Umgesetzt** (`godot/scripts/city/`)
| Datei | Inhalt |
|---|---|
| `facade_kit.gd` | **Fassaden-Bausatz** für alle 125 Stadt- und Kundengebäude außer Hallen: Wand mit echten Öffnungen (Rechteck-Subtraktion je Seite), Sockel, Gesims über dem EG, Fallrohre an Giebelhäusern; **15.427 Fenster** mit Laibung, Rahmen, Sprosse/Kämpfer, Fensterbank; Stile Wohnhaus (3-m-Achsen), Geschäftshaus (größere Fenster mit Kämpfer), Bürohaus (Fensterbänder 1,5 m, dunkle Profile); **97 Haustüren** (Haus: Tür, Stufe, Vordach, Hausnummer; Mehrfamilienhaus: Glastür, Klingel; Bürohaus: Glasportal mit Vordach); **354 Balkone** (Mehrfamilienhäuser, jede zweite Achse ab 1. OG, Glasbrüstung); **41 Schaufenster** mit Ladeninnerem, Rahmen, Pfosten, Tür, gestreifter Markise, Ladenschild (Name aus den Daten) |
| `interior.gdshader` | **Fenster mit Raumtiefe** (Interior Mapping): Blickstrahl gegen einen Raumquader → Rückwand mit Sofa/Bild/Regal, Seitenwände, Boden, Decke, Vorhänge; Modus Laden (Regaleinheiten mit Waren, Deckenleuchten) und Büro (Schränke, Leuchtbänder). Das Innere leuchtet selbst (keine Sonne im Raum), die Scheibe spiegelt; **nachts** brennt Licht in ~55 % der Wohnungen, fast allen Läden, ~45 % der Büros (warm/kühl je Fenster) – globales `city_night` aus der Atmosphäre |
| `streetscape.gd` | **Straßenmöbel** (602): Bänke, Mülleimer (2 Farben), Fahrradständer mit 1–3 Rädern, Briefkästen, Litfaßsäulen mit Plakaten, Bushaltestellen (Glas, Plakat, Sitzbank), Hydranten, **168 Verkehrszeichen** (Tempo 30/50, Zebrastreifen, Vorfahrt achten, Halteverbot, Haltestelle; Rückseiten) – MultiMesh je Variante und 256-m-Kachel, Kollision aus den Daten; **Rinnsteine** an allen Fahrbahnrändern; **546 Schachtdeckel/Abläufe**; **14 Parkplätze** mit Markierung; **40 Zufahrten**; **82 Hintergrundgebäude** (ohne Kollision); **Paketstation** „PaketBox 24/7“ (Fächer, Terminal, Display, Schild, Kollision) |
| `city_textures.gd` | Verkehrszeichen-, Plakat- und Schachtdeckel-Atlas (beim Start gezeichnet; Ziffern als Label3D) |
| `city_mesh.gd` | Geometrie-Baukasten (Quader, gedrehte Quader, Zylinder, Kugeln, Flächen mit Tangenten/UV2) |

- **LOD:** je Stadtblock ein Satz Nah-Meshes (Wand, Rahmen, Metall, Stein, 3 Glasarten, Markisen) und die bisherige
  Texturbox als Fern-Mesh; Umschaltung mit Überblendung bei 20 % der Sichtweite (110–220 m zur Blockmitte).
  Möbel blenden je Kachel aus. Schatten werfen nur Wände, Balkone/Vordächer und Markisen.
- **Vergleich im selben Stand:** `--fassaden=alt` (Texturboxen wie vor G6), `--strassenraum=aus`.
- **Export:** `streetscape.json` enthält jetzt die Paketstation (`npm run world:export`).

**Messung** (1280×720, `--vsync=aus`, 11:00 Uhr, AMD Radeon integriert; vorher = `--fassaden=alt --strassenraum=aus`)

| Blickpunkt | Mittel vorher | Mittel nachher | Hoch vorher | Hoch nachher |
|---|---|---|---|---|
| Empfang | 24,4 FPS | 30,1 | 15,8 | 18,1 |
| Flur | 21,8 | 23,0 | 13,7 | 14,9 |
| Eingang | 29,8 | 35,9 | 19,2 | 21,6 |
| Parkplatz | 29,1 | 32,9 | 16,4 | 19,7 |
| Straße | 32,7 | 33,4 | 18,2 | 18,8 |
| Kreuzung | 32,4 | 35,5 | 17,4 | 19,1 |
| Überblick | 42,6 | 48,0 | 25,1 | 27,8 |

Kein Leistungsverlust (die Werte streuen auf der iGPU um ± 15 %; die Fassaden-Wände verdecken mehr als die
Texturboxen). Draw Calls +130 … +500, Dreiecke Straße Mittel 0,71 → 0,94 Mio., Grafikspeicher +83 MB,
Arbeitsspeicher +19 MB, Weltaufbau +1,2 s (Fassaden werden beim Start erzeugt – vorgebaute Szenen: G11).
Ein erster Stand mit Rahmen als Quadern und weiterem Nahbereich kostete bis 20 % – behoben durch Rahmen als
Einzelflächen, kürzeren Nahbereich, keine Schatten kleiner Teile und Freigabe der Baudaten.

**Tests:** `--citytest` (neu, `npm run godot:citytest`, 14 Prüfungen): Bausatz an allen Gebäuden außer Hallen,
Fenster-/Tür-/Balkon-/Hallentor-Anzahl, alle Schaufenster mit Schild, LOD-Bereiche, alle Möbel/Zeichen/Schachtdeckel/
Parkplätze/Hintergrundgebäude, Kollision von Bank und Paketstation, Stadtgebäude blockieren, Nachtwert.
Alle bisherigen Godot-Tests ohne und mit Kern grün, `npm test` 210/210, Typprüfung.

Bilder: `docs/screenshots/godot-g6/vorher/`, `.../nachher/`, `.../nacht/` (`--cityshots=ORDNER`).

**Bewusst nicht Teil von G6:** geparkte Autos (162, kommen mit den Fahrzeugmodellen in **G7**), Bedienung der
Paketstation und die Wohnsiedlung (**G9**); Hallenwände bleiben Texturboxen (Wellblech-Raster), bekommen aber
**Sektionaltor und Seitentür** (11 Hallen); die Fassade des Firmengebäudes bleibt unverändert (eigenes Modell).

Als Nächstes laut Reihenfolge: **G7 · Fahrzeuge und Verkehr**.

## 27. G7 – Fahrzeuge und Verkehr (abgeschlossen 25.11.2026)

Ausgangslage: KI-Verkehr in Godot = gleiche Kisten (Quader, Glasband, Zylinderräder), geparkte Autos fehlten, die
Firmenwagen waren aus Quadern gebaut. Das Hauptspiel hat einen vollständigen Fahrzeuggenerator
(`src/world/cars/carShape.ts`: 10 Klassen, eigene Designs, Innenraum, Räder, Lichter, zwei Detailstufen).

**Vorgehen wie bei G4 (begründet):** Statt 550 Zeilen Generator nach GDScript zu übertragen, wird **die erzeugte
Geometrie exportiert** – exakt dieselben Fahrzeuge in beiden Welten, wiederholbar, Regel „Daten nur aus TypeScript“
erfüllt. `core/exportCars.ts` (Teil von `npm run world:export`) schreibt `godot/assets/models/cars.bin` (6,5 MB,
Float32-Felder) und das Inhaltsverzeichnis `godot/data/cars.json` mit Prüfsumme – ändert sich der Generator, meldet
der bestehende Export-Test in `npm test` veraltete Daten. `cars.bin` ist im Export-Filter des Windows-Builds.

**Umgesetzt** (`godot/scripts/cars/`)
| Datei | Inhalt |
|---|---|
| `car_library.gd` | lädt die Geometrie, baut je Klasse das **Detailmodell** (Materialgruppen wie im Hauptspiel: Lack mit Klarlack, Glas, Chrom, Scheinwerfer/Display, Rückleuchten, Blinker links/rechts, Kennzeichen, dunkle Teile + Innenraum; ~5.800 Dreiecke), das **Fernmodell** (Stufe 1 + grobe Räder, Vertexfarben; ~1.450) und den **Stellvertreter** (Karosserie, Kabine, Räder; 46 Dreiecke); Räder mit Reifenprofil und Felgen; Lackfarben und Verkehrsklassen mit denselben Gewichten wie `carFleet.ts` |
| `car_fleet.gd` | Port von `CarInstances`: Detailmodell nah, Fernmodell mittel, Stellvertreter fern (ohne Schatten); **Räder drehen und lenken** (Lenkwinkel aus Gierrate und Radstand), **Federung** (Nicken beim Bremsen/Beschleunigen, Neigen in Kurven), **Bremslicht** (Verzögern, Stehen), **Blinker** (1,4 Hz); Instanzen je Bild verdichtet (`visible_instance_count`) |

- **KI-Verkehr** (`traffic.gd`): Verkehrslogik unverändert (wie `trafficSim.ts`, feste 4,3 m wie im Hauptspiel);
  Klasse und Lackfarbe je Fahrzeug, Blinker vor/beim Abbiegen. Die alten Kisten-MultiMeshes sind entfernt.
- **162 geparkte Autos** (`streetscape.json`) als eigene, statische Instanzgruppe – sie wird nur neu verteilt, wenn
  sich die Kamera um mehr als 4 m bewegt (spart die Arbeit je Bild); Kollision als Quader über den Straßenraum.
- **Firmenwagen** (`vehicle.gd`) wie im Hauptspiel: Servicewagen = Hochdachkombi, Transporter, IT-Werkstattwagen =
  Lieferwagen; Firmenfarbe mit Klarlack, Beschriftung „NEXUS IT SYSTEMS · Vor-Ort-Service“, Kennzeichen,
  Scheinwerfer/Rückleuchten/Blinker; die Physik-Räder sitzen jetzt an den Radpositionen und mit dem Radius der Klasse,
  Reifen und Felgen drehen/lenken mit `VehicleWheel3D`.
- **Ich-Perspektive im Fahrzeug** (in G3 angekündigt): **V** beim Fahren wechselt zwischen Fahrersitz (Innenraum,
  Armaturenbrett) und Verfolgerkamera; Hilfe im HUD ergänzt.
- **Detailstufen nach Sichtweite:** Detailmodell bis 25/35/45/60 m, Fernmodell bis 70/100/140/200 m
  (Niedrig/Mittel/Hoch/Ultra), darüber Stellvertreter.

**Messung** (1280×720, `--vsync=aus`, 11:00 Uhr, AMD Radeon integriert) – **im direkten Wechsel** mit dem G6-Stand
(Worktree des letzten Commits), weil die iGPU über lange Testreihen um bis zu 15 % schwankt:

| Blickpunkt | Mittel G6 | Mittel G7 | Hoch G6 | Hoch G7 |
|---|---|---|---|---|
| Empfang | 26,0 / 27,6 | 25,5 / 23,3 | 16,0 / 16,2 | 15,1 / 15,5 |
| Eingang | 28,5 / 28,9 | 30,7 / 28,9 | 18,4 / 19,5 | 17,7 / 17,7 |
| Parkplatz | 29,5 / 26,2 | 28,9 / 26,9 | 16,7 / 15,9 | 14,2 / 14,2 |
| Straße | 27,6 / 30,1 | 28,9 / 28,5 | 16,8 / 16,8 | 15,7 / 15,9 |
| Kreuzung | 28,0 / 27,6 | 31,2 / 29,4 | 15,6 / 15,8 | 15,0 / 19,1 |
| Überblick | 42,9 / 39,4 | 42,5 / 40,6 | 23,1 / 24,1 | 23,6 / 28,3 |

„Mittel“ gleichauf, „Hoch“ meist in der Streuung, am Firmenparkplatz −11 % (drei Detailmodelle direkt vor der
Kamera). Draw Calls +200 … +430, Grafikspeicher +3 MB, Weltaufbau unverändert. Ein erster Stand ohne dritte Stufe und
mit allen 250 Autos je Bild kostete bis 37 % – behoben durch den Stellvertreter und die statische Gruppe der geparkten
Autos.

**Tests:** `--cartest` (neu, `npm run godot:cartest`, 14 Prüfungen): Modelle geladen (Prüfsumme), Materialgruppen,
Dreiecke je Stufe, Verkehr mit ≥ 6 Klassen/≥ 5 Farben, alle geparkten Autos, Detailstufen nach Entfernung (Räder nur
nah), Federung + Bremslicht + Blinker, IT-Werkstattwagen als Lieferwagen mit Rädern an den Klassenpositionen,
Ein-/Aussteigen und V (Fahrersitz ↔ Verfolger, Augenpunkt im Fahrzeug). Verkehrstest (keine Überschneidungen, keine
Rotlichtverstöße), GPS-Autopilot, Kundenbesuch, Werkstatt und alle übrigen Tests ohne und mit Kern grün,
`npm test` 210/210, Typprüfung.

Bilder: `docs/screenshots/godot-g7/tag/` und `.../nacht/` (Firmenparkplatz, Kreuzung, parkende Autos, Auto nah,
Gewerbestraße, Fahrt Verfolger/Fahrersitz; `--carshots=ORDNER`).

**Bewusst nicht Teil von G7:** Lichtkegel für KI-Fahrzeuge nachts (nur emissive Scheinwerfer, wie im Hauptspiel),
Lenkrad dreht nicht mit, Türen öffnen sich nicht; Fahrmodell der Firmenwagen bleibt Godots `VehicleBody3D` (Phase 5).

Als Nächstes laut Reihenfolge: **G8 · Menschen** (Figuren, Passanten, Besucher, Personal, NPC-LOD).

## 28. G8 – Menschen (abgeschlossen 26.11.2026)

Ausgangslage: In Godot gab es nur Kundenfiguren aus Kapseln und Kugeln an den Kundenhäusern – keine Passanten, kein
Personal, keine Besucher. Das Hauptspiel hat geriggte Menschen (`src/world/characters/human.ts`: Menschenmodell
`mannequin.glb` mit 53 Knochen und Motion-Capture-Animationen, Kleidung über Körperregionen, Kopf aus dem
Figurenbaukasten mit Canvas-Gesichtern) und eine Passanten-Navigation (`crowd.ts`, `pedestrians.ts`).

**Vorgehen:** Das Modell wird in Godot direkt importiert (Skelett, Skin, Animationen); Aufbereitung, Kopf-Baukasten,
Gesichter und Verhalten sind nach GDScript bzw. in Shader portiert. **Daten** (Aussehen der Passanten und Kunden,
Gehweg-Graph, Hindernisse, Bänke, Sitzplätze, Wegpunkte am Empfang) kommen aus TypeScript: `core/exportPeople.ts`
schreibt `godot/data/people.json` (Teil von `npm run world:export`, vom Export-Test geprüft) – das Aussehen entsteht mit
demselben Generator und denselben Seeds wie im Hauptspiel. Personal und Besucher hängen vom Spielstand ab: ihr Aussehen
liefert der Kern über die neue Funktion **`core.looks`** (`employeeLook`/`npcLook` wie im Hauptspiel).

**Umgesetzt** (`godot/scripts/people/`)
| Datei | Inhalt |
|---|---|
| `human_body.gd` | lädt `assets/models/people/mannequin.glb` einmal und bereitet es auf wie `loadHumans`: Körperregion je Eckpunkt aus dem stärksten Knochen (Haut, Oberteil, Ober-/Unterarm, Becken/Oberschenkel, Unterschenkel, Schuh, Kopf, Bauch, Hand), Verschlanken der Gliederpuppe (Arme, Beine, Brustkorb radial zur Knochenachse), Taubin-Glättung, glatte Normalen über Segmentgrenzen; Kopfmaße, Gürtelhöhe; Bewegungen als Schleife (~70 ms beim ersten Laden) |
| `cloth.gdshader` | Kleidung: Farbe je Körperregion als Instanz-Parameter (ein Material für alle), Webstruktur und Falten, Gürtel mit Schnalle, Haut glatter |
| `head_builder.gd` | Port von `buildHead`: Kopf, Ohren, Nase, Hals, 9 Frisuren, Bärte, Brillen, Kopfbedeckungen, Headset/Kopfhörer aus denselben Grundkörpern wie Three.js (Kugelausschnitt, Zylinder, Torus, Kapsel, Quader); Köpfe werden je Aussehen geteilt; Handgegenstände, Taschen, Rucksack |
| `face.gdshader` | Port von `drawFace` als **Shader** statt Canvas-Bild: Augen mit Iris/Pupille/Glanzpunkt, Lider, Lidstrich, Wimpern, Brauen, Mund (offen, fröhlich, wütend, müde, neutral), Wangen, Bartschatten, Sommersprossen, Leberfleck, Grübchen, Narbe, Falten – Mimik, Lidschlag und Mund wechseln über Instanz-Parameter ohne neue Texturen |
| `human.gd` + `human_poser.gd` | Figur wie `createHuman`: Grundbewegungen Stehen/Reden/Gehen/förmlich Gehen/Joggen/Sprinten/Sitzen überblendet, Tempo an die echte Geschwindigkeit angepasst; Körperbau über Knochenskalierung (`SkeletonModifier3D` nach der Animation); Gesten als Armrichtungen über der Animation (Telefon, Handy, Uhr, Tragen, Arme verschränkt, Hände in den Taschen, Kaffee, Tippen, Nachdenken, Jubeln, müde, Ärger, Winken, Daumen hoch); Blick zur Spielfigur, Umschauen; Telefon/Becher/Paket/Taschen an den Händen |
| `crowd_sim.gd` | Port von `CrowdSim`: Gehweg-Graph mit Dijkstra, Rechtsgehen mit eigener Spur, Ausweichen (Passanten, Spielfigur, Hindernisse), Zebrastreifen (warten auf freie Fahrbahn), Festsitz-Erkennung in drei Stufen, höchstens zwei Passanten vor dem Firmengelände |
| `pedestrians.gd` | Port von `buildPedestrians`: Rollenmischung, Pausen an ruhigen Stellen (telefonieren, Handy, Uhr, umsehen, Schaufenster), Gespräche bei Begegnungen, Joggende, Kuriere mit Paket, Polizeistreife; drei feste Figuren auf Bänken; Kollision für die Spielfigur; Neuverteilung außer Sicht |
| `office_people.gd` | Personal an den Plätzen (Stammbüro, Mitarbeiterbüro im Anbau) mit dem Tagesablauf aus `employeeActivity` (gleiche Zufallsfunktion), Jubeln nach erledigtem Ticket; Besucher folgt dem Status im Kern über die Wegpunkte des Hauptspiels, die Schiebetür öffnet über den Türsensor, Miene wie `visitorExpression` |

- **Kundenfiguren** an den Haustüren sind jetzt Menschen mit dem Aussehen aus dem Hauptspiel (winken zur Begrüßung,
  schauen zur Spielfigur, sprechen im Dialog).
- **Überquerende Passanten** sind Hindernisse für den KI-Verkehr; Passanten warten am Zebrastreifen auf Fahrzeuge
  (auch Firmenwagen).
- **Detailstufen (NPC-LOD):** Schatten nur bis 32 m, Skelett-Animation ab 25/45/70 m nur jedes 2./3./4. Bild (gleiche
  Gesamtzeit), Gesicht bis 30 m, Personal über 20 m Entfernung wird nicht animiert.
- **Grafikoption „Passanten“** (0/8/12/16/22; Voreinstellungen 8/12/16/22 wie die Sichtweiten des Hauptspiels), wirkt
  sofort.

**Messung** (1280×720, `--vsync=aus`, 11:00 Uhr, AMD Radeon integriert) – im direkten Wechsel mit dem G7-Stand
(Worktree des letzten Commits), je zwei Durchgänge:

| Blickpunkt | Mittel G7 | Mittel G8 | Hoch G7 | Hoch G8 |
|---|---|---|---|---|
| Empfang | 30,1 / 30,6 | 30,2 / 30,3 | 17,5 / 17,5 | 17,5 / 16,4 |
| Flur | 23,2 / 23,2 | 23,1 / 22,9 | 14,5 / 14,4 | 14,3 / 13,9 |
| Eingang | 35,3 / 34,8 | 34,7 / 34,5 | 20,7 / 20,9 | 20,6 / 19,9 |
| Parkplatz | 32,6 / 32,8 | 32,0 / 32,3 | 18,6 / 17,1 | 18,7 / 18,2 |
| Straße | 32,1 / 32,2 | 32,2 / 32,2 | 17,6 / 17,6 | 17,8 / 17,1 |
| Kreuzung | 35,4 / 35,0 | 34,4 / 34,9 | 18,7 / 18,0 | 18,7 / 18,4 |
| Überblick | 47,9 / 46,3 | 43,2 / 43,6 | 27,6 / 27,1 | 27,0 / 26,1 |

Innen und auf Straßenhöhe gleichauf (Streuung), im Überblick „Mittel“ −8 % (alle Passanten im Bild, Animation der
fernen Figuren). Draw Calls +14 … +85, Weltaufbau unverändert (Modell wird beim ersten Menschen in ~70 ms aufbereitet).

**Tests:** `--peopletest` (neu, `npm run godot:peopletest`, 26 Prüfungen): Modell (53 Knochen, Schleifen),
Körperregionen, Köpfe je Aussehen geteilt, Körperbau, Geste Telefonieren (Hand am Ohr, Telefon), Mimik/Lidschlag/Mund,
Gehtempo, Anzahl und eigenes Aussehen der Passanten, Bewegung, Abstand zu Hindernissen, Firmenvorplatz, Gehweghöhe,
Schatten nur nah, Zebrastreifen-Hindernisse, Bankfiguren, Grafikoption, Kundenfiguren, Personal am Platz mit Aussehen
vom Kern, Tagesablauf, Besucher vom Gehweg über die Schiebetür zur Theke und wieder hinaus. Kerntest prüft
`core.looks` gegen `employeeLook`. Alle übrigen Godot-Tests ohne und mit Kern grün, `npm test`, Typprüfung.

Bilder: `docs/screenshots/godot-g8/tag/` und `.../nacht/` (Gehweg, Passant nah, Bank, Büro, Büro nah, Empfang,
Kunde an der Tür; `--peopleshots=ORDNER`).

**Bewusst nicht Teil von G8:** Besucher tragen ihr Gerät noch nicht sichtbar zur Theke (Gerätemodelle gehören zu
G4b/G5), keine Gesprächsdialoge mit Personal per E in Godot (Firmenmenü G5b–e), Bewohner der Wohnsiedlung (G9).

Als Nächstes laut Reihenfolge: **G9 · Wohnsiedlung und Nacht**.

## 29. G9a – Wohnsiedlung „Rosenhang“ (abgeschlossen 26.11.2026)

G9 ist groß (Siedlung außen und innen, Bewohner, Einbruch, Keller, Nachteinbrüche mit Wachen und Kameras) und wird in
Teilschritten umgesetzt; G9a bringt die Siedlung selbst.

**Vorgehen wie bei G7 – Geometrie exportieren statt nachprogrammieren:** Der Außenbau der Siedlung lag im Hauptspiel in
einer Funktion mit Materialien und Szene. Er ist jetzt getrennt: `src/world/rooms/residentialGeometry.ts`
(`residentialBatch`) erzeugt nur die Geometrie je Material und 100-m-Kachel; `residential.ts` setzt wie bisher die
Materialien (im Browser geprüft: 103 Meshes, gleiche Dreieckszahl, keine Fehler). Die Innenräume liefert `interiorParts`
(`residentialInterior.ts`), derselbe Aufbau wie `buildHouseInterior`. `core/exportResidential.ts` (Teil von
`npm run world:export`) schreibt daraus `godot/assets/models/residential.bin` (12,4 MB) und
`godot/data/residential_geo.json` (Inhaltsverzeichnis mit Prüfsumme). Innenräume werden als Quader (Maße + Farbe)
gespeichert, Hecken und Büsche als Platzierungen – ein erster Export mit allen Dreiecken war 74 MB groß.

**Umgesetzt** (`godot/scripts/residential/residential.gd`)
- **46 Häuser** (Einfamilien-, Reihen-, Mehrfamilienhäuser) mit Fensteröffnungen, Sattel- und Flachdächern, Türen,
  Vordächern mit Leuchten, Garagen, Gartenhäusern, Terrassen, Zufahrten, Mülltonnen, Briefkästen; Wege, Spielplätze,
  Bänke, Lattenzäune (Alpha-Textur), Holzzäune, Mauern – mit den PBR-Materialien der Godot-Welt (Putz, Dachziegel,
  Holz, Beton, Pflaster).
- **Vegetation (G6a):** 85 Hecken, 91 Büsche und die Gartenbäume der Siedlung, Rasenmaske für Häuser, Zufahrten,
  Terrassen, Wege und Spielplätze.
- **Fensterlicht nach dem Tagesablauf** der Bewohner: neue Kernfunktion `core.residentialLights` (wie
  `refreshLights`: Licht je Raum, Fernsehlicht, Treppenhaus-Zeitschaltlicht, Zustand je Wohnung), einmal je Spielminute
  abgefragt; Fernseher flackern bläulich, Lichtflecken vor beleuchteten Erdgeschossfenstern, Vordachleuchten nachts an.
- **Innenräume** der bis zu 8 nächsten Häuser (Laden < 38 m, Entladen > 55 m): Räume unbeleuchtet gerendert mit
  „Licht an / Tageslicht / dunkel / Fernsehlicht“ je Raum, Bildschirme laufen beim Fernsehen bzw. am PC; Geräte
  (Fernseher, Konsole, PC, Laptop, Monitor) sind eigene Teile – vorbereitet für den Einbruch (G9c).
- **Kollision** (Häuser, Garagen, Gartenhäuser, Zäune, Hecken, Mülltonnen, Bänke, Bäume) und **Klingelschilder**:
  E liest das Klingelschild (Namen, beleuchtete Fenster), E kurz danach klingelt – Antworten wie im Hauptspiel über
  `core.residentialDoor`.

**Leistung:** Aufbau 120–160 ms, 93 Meshes, 87.000 Dreiecke (Laub über die Vegetation), 554 Kollisionsformen.

**Tests:** `--restest` (neu, `npm run godot:restest`, 15 Prüfungen): Daten, Meshes, Kollision, Klingelschilder,
Vegetation und Rasenmaske, Hauswand hält die Figur auf, Innenräume laden/entladen nach Entfernung, Fensterlicht und
Fernsehlicht im Innenraum, Vordachleuchten, Klingelschild lesen und klingeln. Kerntest prüft beide neuen Funktionen.
Bilder: `docs/screenshots/godot-g9a/tag/`, `.../nacht/` (`--resshots=ORDNER`).

Als Nächstes: G9b · Bewohner (Abschnitt 30).

## 30. G9b – Bewohner der Wohnsiedlung (abgeschlossen 26.11.2026)

Port von `buildResidents` (`src/world/rooms/residents.ts`); die Regeln bleiben im Kern (`src/systems/residents`).
- **Neue Kernfunktionen:** `core.residents(Häuser)` liefert für die Häuser mit geladenem Innenraum je Person Aussehen
  (wie `lookOf`: npcLook, Kinder kleiner), Tätigkeit und Platz (Raum, u/v, Geschoss, Pose, Blickrichtung,
  Oberkörper-Aktion) oder „nicht zu Hause“, die Eingangsplätze der Wohnungen und die Spielplätze;
  `core.residentPath` liefert den Weg durch das Haus (Innentüren, Treppe) wie `pathBetween`.
- **Godot** (`godot/scripts/residential/residents.gd`): höchstens 14 Bewohner drinnen (die nächsten), Menschen aus G8;
  sitzen (Sofa, Schreibtisch), stehen (Küche, Bad), liegen im Bett, gehen über Türen und die Treppe (Höhe zwischen den
  Wegpunkten angeglichen); wer geht, läuft zur Tür und draußen über den Gartenweg 35 m die Straße entlang, wer kommt,
  umgekehrt (höchstens 8 draußen); nachmittags bis zu drei Kinder auf jedem Spielplatz, ein Elternteil mit Handy auf der
  Bank; nachts wandern drei Leuchten in beleuchtete Räume mit Bewohnern (Fernsehlicht bläulich).
- Abgleich einmal je Sekunde bzw. Spielminute.

**Tests:** `--residentstest` (neu, `npm run godot:residentstest`, 9 Prüfungen: Sitzen, Geschosshöhe, Wegeanfrage,
zum Bett gehen und hinlegen, Spielplatz, Haus verlassen und draußen weiter, Raumleuchte nachts); Kerntest prüft beide
Funktionen. Bilder: `docs/screenshots/godot-g9b/` (Bewohner hinter dem Fenster, Tag und Nacht).

**Noch nicht Teil von G9b:** Geräuschpegel aus den Wohnungen (kommt mit G10 Audio), Aufwachen/Nachsehen beim
Einbruch (G9c).

Als Nächstes: G9c · Keller (Abschnitt 31).

## 31. G9c – Keller (abgeschlossen 26.11.2026)

Der geheime Keller (`src/world/rooms/basement.ts`) ist im Hauptspiel prozedural gebaut und nutzt Canvas-Texturen
(Beton, Bildschirminhalte, Neon-Schriftzug, Warnschild). Deshalb wie in G4 ein **glTF-Export aus dem laufenden
Hauptspiel**: neuer DEV-Befehl `export-keller` (`src/dev/exportKeller.ts`, Speichern über den Entwicklungsserver) schreibt
`godot/assets/models/keller.glb` (4 MB) und `godot/data/keller.json`.
- **Exportiert:** Rohbau, Treppe mit Schacht, Rechnerplatz, Serverrack, Arbeitsbank mit Lochwand, Tresor, Kisten,
  Rohre und Lüftung; die Kellertür im Flur; dazu **28 Vorlagen** der zustandsabhängigen Teile (Monitore je Bildschirm-
  inhalt, Monitorarm, Rechner, Sicherheitseinschübe, Zubehör der Arbeitsbank Stufe 2/3, Regal, Lagerteile, rote LED für
  gestohlene Ware, Gegenstände auf der Arbeitsbank, Paket, Türschilder, Siegel, Alarmleuchte). Im Hauptspiel tragen
  die Laufzeit-Gruppen jetzt einen Einbauplatz-Namen (`dynamic('monitors')` …); der Export schreibt ihre Lage.
- **Godot** (`godot/scripts/residential/keller.gd`): der Keller liegt **unter der Welt** (y = −20; im Hauptspiel eine
  eigene Fläche auf Bodenhöhe); Kellertür und Treppe versetzen die Spielfigur. Die Laufzeit-Teile werden aus den
  Vorlagen nach dem Spielstand zusammengesetzt – dieselbe Anordnung wie `sync` im Hauptspiel – aus der neuen
  Kernfunktion `core.keller` (Besitz, Versiegelung, Alarm, Ausbaustufen, Lagerbestand, Arbeitsbank, Pakete).
  Pakete lassen sich mit E auspacken (Kern: `unpackParcel`), versiegelt wird man hinausbegleitet, die Alarmleuchte
  blinkt und das Neonlicht wird rot. Im Keller schaltet die Atmosphäre auf Kellerlicht (keine Sonne, kaum
  Umgebungslicht, kein Nebel) – sonst überstrahlte der Himmel den Raum.
- **Weltboden:** statt einer unendlichen Ebene eine 2 m dicke Bodenplatte – unter einer Ebene würde Godot jeden Körper
  nach oben drücken. Die Rücksetzung beim Durchfallen lässt den Keller aus.
- **Noch nicht Teil von G9c:** die Keller-Oberflächen (Schattenmarkt, Zugriffsprogramm, Wallet, Arbeitsbank, Lager,
  Netzwerkstatus) – sie gehören zu den Computer-Oberflächen (**G5b–e**); bis dahin meldet der Bedienpunkt das.
  Pakete werden direkt ausgepackt (Tragen zur Arbeitsbank folgt mit dem Gegenstandssystem in G5b–e).

**Tests:** `--kellertest` (neu, `npm run godot:kellertest`, 13 Prüfungen: Modell und Vorlagen, Tür ohne Keller,
Ausbaustufen, Regale/Bestand/Arbeitsbank/Pakete, gestohlene Ware, Treppe hinunter und Stehen auf dem Kellerboden,
Treppe hinauf, Paket auspacken über den Kern, Razzia mit Siegel, Alarmleuchte); Kerntest prüft `core.keller`.
Bilder: `docs/screenshots/godot-g9c/` (`--kellershots=ORDNER`).

Als Nächstes: G9d · Einbruch in Wohnungen (Abschnitt 32).

## 32. G9d – Einbruch in Wohnungen (abgeschlossen 27.11.2026)

Port von `buildHomeBreakIn` (`src/world/rooms/homeBreakIn.ts`); alle Regeln bleiben im Kern
(`src/systems/residential/burglary`, `noise`, `loot`) und werden über die vorhandenen Systemfunktionen aufgerufen
(`homeBreakIn`, `homeSearch`, `homeTakeDevice`, `homeDetected`, `homeLeave`, `homeNote`).
- **Neue Kernfunktionen:** `core.homePlan` (Bewohner, Beobachtung, Ausrüstung, Notizbuch, Zugänge mit Chance, Lärm
  und Werkzeug, Sperrgrund – wie `openPlan`) und `core.homeRules` (Geräuschtabelle, Abklingen der Unruhe);
  `core.residentialLights` meldet zusätzlich, ob gerade geplant werden kann (nachts, ohne Fahndungssperre) und welche
  Erdgeschossfenster gekippt sind. Der Export enthält je Haus die Möbel (Grundfläche, Höhe, durchsuchbar).
- **Godot** (`godot/scripts/residential/home_break_in.gd`, `godot/scripts/ui/info_panel.gd`):
  - nachts statt Klingelschild „Einbruch planen“ an Haus- und Terrassen-/Hoftür, „Fenster untersuchen“ an gekippten
    Erdgeschossfenstern; **Planungsfenster** (allgemeines Info-Fenster, auch für G5b–e gedacht),
  - **Schloss-Minispiel** (Stifte nacheinander, Leertaste/Linksklick im grünen Bereich, Fehlversuche sind laut,
    Zeitlimit, Q bricht ab) – das Ergebnis geht als Qualität an den Kern,
  - **begehbares Haus:** die Hauskollision wird durch Wände mit Türöffnungen je Geschoss, Geschossdecken mit Treppenloch,
    Treppe als Rampe mit Geländer, Möbel und Stufen vor den Türen ersetzt (Godot rechnet echt in 3D statt mit
    Bodenhöhen-Funktion wie das Hauptspiel); im Mehrfamilienhaus ist nur die eigene Wohnungstür offen,
  - **E durchsucht** Möbel (Fortschritt, wiederholtes Geräusch) bzw. **packt Geräte ein** – das Gerät verschwindet aus
    dem Innenraum und seiner Kollision; **C duckt** (halbe Geschwindigkeit, tiefer Blick, leiser, schwerer zu sehen);
    Rennen ist laut, Umstoßen sehr laut,
  - **Bewohner:** Geräusche kommen gedämpft durch Wände und Decken an (gleiche Formeln wie `noise.ts`), Schlafende
    wachen auf und machen Licht, Wache sehen nach (vorgegebene Plätze über `Residents.set_override`), wer dich im selben
    Raum oder sehr nah sieht, ruft die Polizei (`homeDetected`); Anzeige mit Lautstärke und Lage,
  - **Verlassen** durch eine Tür oder das Fenster beendet den Einbruch (`homeLeave`), bei Festnahme geht es zur Firma.
- **Noch nicht Teil von G9d:** Geräusche als Ton (G10 Audio); Ausrüstung anlegen und Beute verkaufen laufen über
  Inventar und Keller-Oberflächen (G5b–e).

**Tests:** `--homebreaktest` (neu, `npm run godot:homebreaktest`, 16 Prüfungen: Zugänge nachts/tagsüber, Planungsfenster,
Minispiel, Ergebnis an den Kern, durch die Haustür hinein, Treppe hinauf, Außenwand, durchsuchen mit Lärm, Gerät
einpacken, Aufwachen, Entdeckung, Ducken, Verlassen); Kerntest prüft `core.homePlan` und `core.homeRules`.
Bilder: `docs/screenshots/godot-g9d/` (`--homebreakshots=ORDNER`).

Als Nächstes: G9e · Nachteinbrüche (Abschnitt 33).

## 33. G9e – Nachteinbrüche in Kundengebäude (abgeschlossen 27.11.2026)

Port von `buildNightOps` (`src/world/rooms/nightOps.ts`); die Regeln bleiben im Kern (`src/systems/night`).
- **Innenräume der Kundengebäude** (Büro, Ladengeschäft, Lagerhalle, Firmensitz; `src/world/rooms/sites.ts`) als glTF aus
  dem Hauptspiel: neuer DEV-Befehl `export-orte` (`src/dev/exportSites.ts`) → `godot/assets/models/kundenorte.glb`
  (22 MB, viele Canvas-Texturen) und `godot/data/kundenorte.json` (Lichter, Kollision, Bedienpunkte). Sie liegen wie im
  Hauptspiel weit südlich der Stadt (z = −900), 1,2 cm über dem Weltboden; nachts nur Notlicht. Außerhalb der
  Stadt-Rasenmaske wächst kein Gras mehr (vorher drang es durch die Innenraumböden).
- **Daten aus TypeScript:** `godot/data/night.json` (Grundrisse mit Beuteplätzen, Wachrunden, Kameras und Bedienteil;
  Erkennungsregeln; Tempo der Wache; Beutearten; Gebäudetyp je Kunde).
- **Neue Kernfunktionen:** `core.nightPlan` (tagsüber Erkundung über `scoutBuilding`, nachts was man sieht und weiß,
  Nachtauftrag, Notizen, Sperrgrund, Einstiegswege – wie `openPlan`), `core.nightBag` (Tasche, Tempo mit Last,
  Fahndungssterne). Einbruch, Beute, Alarmanlage, Entdeckung und Verlassen über die vorhandenen Systemfunktionen.
- **Godot** (`godot/scripts/residential/night_ops.gd`, `guard_sim.gd`): Bedienpunkt neben jeder Kundentür
  („Gebäude erkunden“ / „Einbruch planen“) mit Planungsfenster; nach dem Einstieg im Innenraum Beute je Gerätetyp
  an ihren Plätzen (E = einpacken), Bedienteil der Alarmanlage mit blinkender LED (Code eingeben bzw. überbrücken),
  schwenkende Kameras (Sichtfeld sichtbar, wenn bekannt), **Wache** als Mensch (G8) mit Taschenlampe auf ihrer Runde –
  Patrouille, Verdacht, Verfolgung, Stellen nach denselben Regeln wie `stepGuard`; Verdachtsbalken, Lärm durch Rennen
  und Beute, C duckt, Beute bremst; Anzeige mit Alarm-Countdown, Polizei, Tasche; hinaus durch die Tür →
  `leaveBuilding`, Festnahme → zurück zur Firma.
- **Noch nicht Teil von G9e:** Tagesbesuche im Innenraum der Kundengebäude (in Godot weiterhin über das Gespräch an der
  Tür, Phase 8) und Geräusche als Ton (G10).

**Tests:** `--nighttest` (neu, `npm run godot:nighttest`, 11 Prüfungen: Fronten und Innenräume, Planungsfenster,
Einstieg in den Innenraum, Beute/Kameras/Wache/Bedienteil, Anzeige, einpacken und Alarmanlage über den Kern, Kamera
erkennt im Sichtkegel, Wache sieht/verfolgt/stellt, Wache läuft ihre Runde, Ducken mit Last, Verlassen);
Kerntest prüft `core.nightPlan` und `core.nightBag`. Bilder: `docs/screenshots/godot-g9e/` (`--nightshots=ORDNER`).

**G9 ist damit abgeschlossen** (G9a Siedlung, G9b Bewohner, G9c Keller, G9d Einbruch in Wohnungen, G9e Nachteinbrüche).
Als Nächstes laut Reihenfolge: **G10 · Audio** (Abschnitt 34).

## 34. G10 – Audio (abgeschlossen 01.12.2026)

Port von `src/systems/audio/AudioSystem.ts` – weiterhin ohne Audiodateien.
- **Klangerzeugung** (`godot/scripts/autoload/sfx.gd`, Autoload `Sfx`): dieselben Bausteine wie im Hauptspiel
  (Sinus/Rechteck/Sägezahn/Dreieck, Tonhöhen-Sweep, „Thud“, Rauschen durch Bandpass mit 0 dB Spitze, Bandpass-Sweep)
  und dieselbe Hüllkurve (exponentiell 0,0001 → Spitze → 0,0001). Statt jedes Mal Web-Audio-Knoten zu bauen, werden
  die 21 Klänge (`SoundName`) einmal beim Start im Hintergrund (WorkerThreadPool, ≈ 0,7 s) in `AudioStreamWAV`
  gerechnet; Schritt und Tippen mit zufälliger Tonhöhe in je 6 Varianten. Doppelte Auslösung innerhalb 60 ms wird
  wie im Hauptspiel unterdrückt.
- **Busse:** Master (Lautstärke aus den Einstellungen, Kompressor bei −14 dB wie im Hauptspiel) ← „Effekte“ und
  „Raumklang“ (Einstellung „Raumklang“ blendet weich aus).
- **Geräuschkulisse** als nahtlose Schleifen: Server-Brummen (50/100/150/523 Hz), Lüftungsrauschen (Tiefpass
  650 Hz), Fernseher durch die Wand (Sprachband mit Silbenrhythmus) und Musik (Bass und Akkord im Takt, Tiefpass
  420 Hz). Pegel und Glättung wie `updateAmbience`/`setNeighbourhood`: Brummen nach Nähe zum Serverraum, gedämpft
  bei offenem Menü; Fernseher/Musik aus den geladenen Wohnungen in der Nähe (`Residential.sound_levels`, gleiche
  Formel wie `residents.soundLevels`). Ob in einer Wohnung Musik läuft, liefert jetzt `core.residentialLights`
  (`units[id].music`) – die Regel steht einmal in `musicOn` (`src/systems/residential/schedule.ts`) und gilt für
  Hauptspiel und Godot.
- **Ereignisse:** alle `sound`-Ereignisse des Kerns (Kasse, Alarm, Einpacken, Lager, Klingel …) und der Meldungston je
  Art (Erfolg/Fehler/sonst); in Godot selbst ausgelöst: Schritte (Schrittlänge 0,68 m, rennend 0,85 m), Türen,
  Schubladen und Hecktür der mobilen Werkstatt, Ein-/Aussteigen, Klingel und Haustür beim Kunden, Kellertür,
  Dietrich-Minispiel, Durchsuchen und Umstoßen beim Einbruch, Tippen der Mitarbeiter im Hauptbüro, Stufenaufstieg
  (Fanfare und Meldung wie in `Game.ts`).
- **Bewusst nicht Teil von G10:** Klänge der Computer-Oberflächen (Klick, Hochfahren, Pieptöne von NexOS,
  Netzwerklabor, PC-Montage, Serverkonsole) kommen mit diesen Oberflächen (G5b–e); 3D-Positionierung einzelner
  Geräusche ist nicht nötig, weil das Hauptspiel sie ebenfalls nicht hat (gleiche Ereignisse wie heute).

**Tests:** `--audiotest` (neu, `npm run godot:audiotest`, 13 Prüfungen: alle Klänge berechnet und ohne Übersteuerung,
Länge der Klingel wie im Hauptspiel, Varianten, nahtlose Schleifen, Kern-Geräusch mit Sperre gegen Doppelauslösung,
Meldungston je Art, Schritte beim Gehen, Tür, Serverraum laut, Hauptbüro leise, Raumklang ausschalten, Tippen der
Mitarbeiter, Stufenaufstieg, Wohnungsgeräusche nach Entfernung, Schleifen laufen im Haus); Kerntest prüft, dass
`core.residentialLights` dieselbe Musikregel wie das Hauptspiel liefert.

Als Nächstes: **G4b · Anbau-Ausstattung** (offen seit G4), danach G5b–e · Computer-Oberflächen.

## 35. G4b – Anbau-Ausstattung nach Spielstand (abgeschlossen 01.12.2026)

Port von `buildAnnex` (`src/world/rooms/annex.ts`). Weil die Ausstattung vom Spielstand abhängt, exportiert das
Hauptspiel **Bausteine**, und Godot setzt sie zusammen:
- **Export (nur DEV):** `src/dev/exportAnnex.ts` + DEV-Befehl **`export-anbau`** (mit `?nobatch`, Texturqualität
  „Hoch“ wie beim G4-Export, sonst fehlen die Normal- und Rauheitskarten) →
  `godot/assets/models/anbau.glb` (4,6 MB) und `godot/data/anbau.json`: Grundausstattung je Raum, Lounge, Tür- und
  Mietschilder, Markierung und aufgestellte Einrichtung je Stellplatz (18), Lieferkiste je Typ, Montageplatz 2;
  Lichter je Raum, Kollisionsflächen, Stellplätze mit Grundfläche und Nutzen, Lieferplätze. Die Bausteine
  (`annexFurniture`, `annexCrate`, `FURNITURE_FOOT`) stehen dafür einzeln in `annex.ts`; das Hauptspiel nutzt sie
  unverändert.
- **Stammgebäude neu exportiert:** Die Mietschilder an der Ostwand (Anbau, Serverraum 2, Werkstatt 2) und die Lounge
  waren in `firmengebaeude.glb` fest eingebacken; sie kommen jetzt aus `anbau.glb` und verschwinden mit der Anmietung.
- **Godot** (`godot/scripts/world/annex.gd`, Klasse `Annex`): Bausteine je Raum zusammengefasst wie das Stammgebäude;
  Räume sichtbar und beleuchtet nur angemietet, Lounge mit Kollision, „Frei · im Firmenmenü anmieten“ wie im
  Hauptspiel; Stellplätze: Markierung und Bedienpunkt (E zeigt „So geht es“/„Nutzen“), aufgestellt mit Kollision;
  **Lieferkisten** stehen an ihrem Lieferplatz bzw. dort, wo sie abgestellt wurden (neue Kernfunktion
  `core.placeCrate`), lassen sich tragen und auf einem passenden Stellplatz mit E aufstellen
  (`company/expansion.installFurniture`); Montageplatz 2 erscheint mit der Werkbank (PC-Montage öffnet sich mit G5).
  Godots vereinfachte Anbau-Möblierung bleibt nur ohne Export (`--interior=godot`).

**Tests:** `--annextest` (neu, `npm run godot:annextest`, 11 Prüfungen: Bausteine geladen, ohne Anmietung leer mit
Mietschildern, Lager angemietet → eingerichtet/beleuchtet, Lounge mit Kollision, freier Stellplatz, Lieferkiste im
Flur, Hinweis mit Kiste in der Hand (passt/passt nicht), Lage an den Kern, aufstellen über den Kern, Regal mit
Kollision, Montageplatz 2); Kerntest prüft `core.placeCrate`. Bilder: `docs/screenshots/godot-g4b/`
(`--annexshots=ORDNER`, alles angemietet und eingerichtet).

Als Nächstes laut Reihenfolge: **G5b–e · Computer-Oberflächen** (Abschnitt 36 ff.).

## 36. G5b – NexOS am Arbeitsplatz-PC (abgeschlossen 01.12.2026)

Erster Teil der Computer-Oberflächen nach Entscheidung **U1** (alles in Godot). Damit die Logik nicht ein zweites Mal in
GDScript entsteht, liefert der Kern **Ansichtsmodelle**, und Godot zeichnet sie:
- **Kern (`core/osViews.ts`, Kernfunktionen `core.os*`):** dieselbe Logik und dieselben Texte wie `src/ui/os` und
  `src/ui/tickets/ticketView.ts` – Desktop (Apps, Fenstergrößen, Zähler), Anmeldung, Posteingang, Ticket-Board
  (Reiter, Liste, Detail mit Aufgaben, Rechnung, Ursachenwahl, Hilfestufen, Übergabe an Mitarbeiter, Außendienst-
  und Werkstattangaben), Fernwartung (Verbinden, Befehle auf dem Kundensystem über `runRemoteCommand`), Terminal
  (`runCommand`; Pausen von `ping`/`tracert` kommen als Verzögerung je Zeile), Firmenübersicht, Wissensdatenbank,
  Serververwaltung, Datenträger-Analyse. Aktionen nennen die freigegebene Systemfunktion (z. B.
  `tickets/tickets.acceptTicket`) – Rückgabetext = Fehlermeldung wie in der HTML-Oberfläche.
- **Asynchrone Kernfunktionen:** `execute` und der Server warten jetzt auf Promises (für das Terminal).
- **Godot** (`godot/scripts/ui/os/`): `nexos.gd` (Anmeldebildschirm, verschiebbare Fenster, Minimieren, Taskleiste,
  Uhr, Zähler am Desktop, Esc meldet ab – Fenster bleiben wie bei einer gesperrten Sitzung), `view_blocks.gd`
  (gemeinsamer Renderer für Text, Kennzahlen, Zeilen, Listen, Schaltflächen, Auswahl, Fortschritt, Symbole – auch für
  G5c–e). Bedienpunkt „Computer benutzen (NexOS)“ am Arbeitsplatz im Hauptbüro. Klänge: Hochfahren, Klick, Tippen.
- **Neuzeichnen nur bei inhaltlicher Änderung:** Patches enthalten immer den ganzen Zustand (siehe G5a/G11). NexOS
  vergleicht deshalb je App nur die Teilbereiche, von denen sie abhängt (wie die Abonnements der HTML-Apps). Ohne das
  zeichnete jedes Fenster jede Sekunde neu; auf der iGPU (15 FPS) stauten sich die Antworten des Kerns bis zu 11 s.
  Gleiche Absicherung für den Keller (rief bei jedem Patch `core.keller`).
- **Behoben:** Bedienpunkte des Anbaus (G4b) waren nicht in der Gruppe „interactable“ (nur per Test auslösbar).

**Tests:** `nexostest` mit echtem DEV-Kern (neu, `npm run godot:nexostest`, auch Teil von `npm run godot:coretest`,
15 Prüfungen: Bedienpunkt, Anmeldung mit Flag, Apps, Post lesen mit Zähler, Ticket annehmen, Terminal mit
`ipconfig`/`ping`, Fernwartung aus dem Ticket mit Befehl auf dem Kundensystem, Firmenübersicht, Wissensdatenbank,
Notizen im Spielstand, Datenträger-Analyse, Esc) – headless und im Fenster auf der iGPU grün; Kerntest prüft
`core.osDesktop`, `core.osTickets`, `core.osTerminal`. Bilder: `docs/screenshots/godot-g5b/` (`--shots=ORDNER`).

Als Nächstes: **G5c · Firmenmenü** (Tab: Aufträge, Kunden, Personal, Finanzen, Großhandel, Firmenentwicklung …).

## 37. G5c – Firmenmenü (abgeschlossen 01.12.2026)

Das Firmenmenü (Tab) hat zwölf Bereiche mit rund 1.600 Zeilen Oberflächencode (`src/ui/manage`, Ticket-Board,
Großhandel, Personal, Diagramme). Statt sie nachzubauen, laufen die **HTML-Ansichten unverändert im Kern**:
- **DOM-Ersatz (`core/domShim.ts`, installiert vor allen Modulen über `core/domInstall.ts`):** Elemente, Text,
  Klassen, Attribute, `data-*`, `style`, Ereignisse, Formularwerte, `innerHTML` (Symbole), SVG und einfache
  Selektoren – genau das, was die Ansichten nutzen. Kein Layout.
- **Brücke (`core/uiBridge.ts`, `core.menuRender(bereich)`, `core.menuEvent(nr, formularwerte, wert)`):** übersetzt
  den Baum in Blöcke – Überschriften, Texte (Stil aus Klassen wie `mg-muted`, `neg`), Kennzahlen (`mg-kpi`),
  Karten (`mg-card`), Spalten (`mg-split`, `mg-grid2`, Ticket-Board), Kartenraster (Ausbauten), Tabellen (mit
  Schaltflächen und Eingaben in Zellen), Balken, Markierungen, Listen, Auswahlfelder und Eingaben (mit „live“, wenn
  die Ansicht auf Änderungen hört) und **Diagramme als SVG-Bild** (Klassen der Stilvorlage als Attribute, Godot
  zeichnet sie mit `Image.load_svg_from_string`). Handler bleiben im Kern; Godot meldet Klicks als Nummer und
  schickt die Werte aller Formularfelder mit (z. B. Mitarbeiterwahl vor „Übergeben“). Aktionen, die im Hauptspiel
  die 3D-Welt brauchen (Bauteil aus dem Lager nehmen), verweisen auf den Ort in Godot. „Einstellungen“ verweist auf
  das Pausemenü und das Grafikmenü von Godot.
- **Godot (`godot/scripts/ui/company_menu.gd`):** Fenster mit Navigation, Uhr/Tag/Kapital, Inhalt mit Bildlauf
  (Position bleibt bei Aktualisierungen erhalten), Tab/Esc schließt; neu gezeichnet wird nur bei inhaltlicher
  Änderung (wie `liveKey` im Hauptspiel). `ViewBlocks` kennt dafür neu: card, columns, grid, table, image, input
  sowie live-Auswahlfelder. Hilfe im HUD: „Tab – Firmenmenü“.

**Tests:** `companytest` mit echtem DEV-Kern (neu, `npm run godot:companytest`, auch in `npm run godot:coretest`,
9 Prüfungen: Tab öffnet, Dashboard mit Kennzahlen und Diagramm, alle 12 Bereiche ohne Fehler, Raum anmieten über den
Klick-Handler der HTML-Ansicht, Ansicht aktualisiert, Auswahlfeld in den Finanzen, Ticket wählen und annehmen,
Tab schließt); Kerntest zeichnet alle Bereiche über `core.menuRender`. Bilder: `docs/screenshots/godot-g5c/`.

Als Nächstes: **G5d · Serverkonsole, Netzwerklabor, PC-Montage** – mit derselben Brücke, soweit die Oberflächen
ohne Ziehen/Canvas auskommen.

## 38. G5d (Teil 1) – Server-Manager (abgeschlossen 01.12.2026)

Der Server-Manager (`src/ui/server/ServerConsole.ts`, 1.429 Zeilen: Active Directory, Freigaben, GPOs, DNS, DHCP,
Hyper-V, Datensicherung, Monitoring, Sicherheit, Linux-Konsole; Übungen, eigene Server, Kundenauftrag) ist eine
**Klasse mit eigenem DOM**. Die Brücke aus G5c wurde dafür erweitert:
- **Oberflächenklassen im Kern (`core/uiBridge.ts`):** `core.panelOpen(art, …)` erzeugt die Klasse einmal mit dem
  DOM-Ersatz und ruft `open()` auf, `core.panelView` liefert eine Momentaufnahme ihres aktuellen DOM als Blöcke,
  `core.panelEvent(art, nr, formularwerte, wert, taste)` löst Klick, Änderung oder **Taste** (Enter in Konsolen)
  aus, `core.panelClose` schließt. Schließt sich die Klasse selbst, meldet die Momentaufnahme `open: false`.
  Handler-Nummern gelten je Oberfläche (Firmenmenü und Werkzeugfenster stören sich nicht). Neue Blöcke: `console`
  (Terminalausgabe mit Farben), Spaltenverhältnisse, senkrechte Navigationslisten.
- **Godot (`godot/scripts/ui/tool_panel.gd`, Klasse `ToolPanel`):** großes Fenster, Esc schließt, neu geholt wird
  nur bei inhaltlicher Änderung der Serverumgebungen bzw. Aufträge. Öffnen über die **Monitoring-Konsole im
  Serverraum** („Server-Manager öffnen“), über NexOS → Serververwaltung (Eigene Server, Übungen, Kundenauftrag) und
  über Serveraufträge im Ticket.
- **Behoben (betrifft alle Brücken-Fenster):** Beim Neuaufbau verloren alte Eingabefelder den Fokus und meldeten
  jedes Mal eine Änderung – eine Endlosschleife, die andere Klicks blockierte; Felder melden jetzt nur geänderte
  Eingaben. Klicks während eines laufenden Ereignisses werden nacheinander abgearbeitet statt verworfen.
  Eingabefelder mit Enter-Handler (Formulare des Server-Managers) und Konsolen werden unterschieden.

**Tests:** `servertest` mit echtem DEV-Kern (neu, `npm run godot:servertest`, auch in `npm run godot:coretest`,
7 Prüfungen: Bedienpunkt im Serverraum, Fenster mit Oberfläche des Hauptspiels, Modulwechsel, eigene Server mit
Linux-Konsole, Befehl mit Enter auf LNX-01, Esc, Öffnen aus NexOS); Kerntest öffnet und schließt den Server-Manager.
Bild: `docs/screenshots/godot-g5d/server_manager.png`.

Als Nächstes: Keller-Oberfläche (Abschnitt 39).

## 39. G5e (Teil 1) – Keller-Oberfläche (abgeschlossen 01.12.2026)

Die Keller-Oberfläche (`src/ui/underground/UndergroundUI.ts` mit Ausrüstung, Nachtgeschäft und Zugriffs-Minispiel)
läuft wie der Server-Manager als **Klasse im Kern** (`core.panelOpen('keller', reiter)`); die Bedienpunkte im Keller
(Rechner, Wallet, Tresor, Router, Arbeitsbank, Lager – G9c) öffnen sie mit dem passenden Reiter.
- **Echtzeit-Minispiel „Zugriff“** (`hackGame.ts`: Spur-Balken, Zeitfenster per Leertaste, Code knacken …): Der
  DOM-Ersatz bietet jetzt `requestAnimationFrame` (Takt 16 ms im Kern) und Tasten-Listener am Dokument;
  `core.panelKey` leitet Tasten aus Godot weiter. Solange ein Zugriff läuft, meldet die Momentaufnahme `live`, und
  `ToolPanel` holt sie alle 80 ms; Leertaste geht an das Minispiel. Neue Blöcke: Spur als Balken, Zeitfenster
  (Spur, grünes Fenster, Läufer).
- Neu gezeichnet wird sonst nur bei inhaltlicher Änderung (Keller, Kapital, Lager, Nacht, Ausrüstung, Tag).

**Tests:** `kelleruitest` mit echtem DEV-Kern (neu, `npm run godot:kelleruitest`, auch in `npm run godot:coretest`,
5 Prüfungen: Keller kaufen, Kellerrechner öffnet die Oberfläche, alle 9 weiteren Reiter, Protokoll mit Eintrag des
Kerns, Esc). Bild: `docs/screenshots/godot-g5e/keller_marktplatz.png`.

Als Nächstes: **G5d (Teil 2)** – Netzwerklabor und PC-Montage, **G5e (Teil 2)** – Charakter-Editor (Canvas bzw.
3D-Vorschau und Ziehen: dafür braucht es eigene Godot-Lösungen statt der Brücke).

## 40. G5d (Teil 2) – Netzwerk-Labor (abgeschlossen 01.12.2026)

Das Netzwerk-Labor (`src/ui/netlab/NetLab.ts`) zeichnet die Topologie als **SVG mit Zeiger-Handlern** (Gerät
anklicken, Kabel ziehen, Gerät verschieben, Kabel löschen). Es läuft wie Server-Manager und Keller als Klasse im Kern:
- **Interaktive SVG-Flächen (Block `svgmap`):** Die Brücke liefert das SVG, eine Trefferfläche je Element mit
  Zeiger-Handler (aus rect/line und translate) und die Nummer des SVG selbst (freie Fläche). Godot rechnet
  Mausposition → SVG-Koordinaten und schickt `core.panelPointer` (pointerdown auf dem obersten Treffer; nach einem
  Zug pointermove mit der Zielposition und pointerup). Der DOM-Ersatz kennt dafür `createSVGPoint`/`getScreenCTM`
  (Einheitsmatrix – Godot liefert schon SVG-Koordinaten) und Zeigerfang. Während eines Zugs zeichnet `ToolPanel`
  erst nach dem Loslassen neu (sonst ersetzt der Neuaufbau die Fläche mitten im Zug).
- **Stile ohne CSS:** Klassen der Stilvorlage (`netlab.css`: Kabelarten, Auswahl, Prüfpfad, Gerätekästen, Schriften)
  werden beim Übersetzen als SVG-Attribute gesetzt.
- **Texte über SVG-Bildern:** Godots SVG-Import zeichnet kein `<text>`. Die Brücke liefert die Texte mit Position
  (alle translate der Vorfahren), Größe, Ausrichtung und Farbe; Godot zeichnet sie über das Bild. Das behebt auch die
  fehlenden Achsenbeschriftungen der Diagramme im Firmenmenü (G5c).
- **Bedienpunkte auf Möbeln:** Liegt ein Punkt (Labor-Laptop, Monitoring-Konsole) in einem 2 m hohen
  Kollisionsquader, rückt er an dessen nächste Kante – sonst verdeckt der Quader die Sichtprüfung der Figur.
- Spaltenverhältnisse der Werkzeugfenster: Palette/Navigation schmal, Arbeitsfläche breit, Seitenleiste mittel.

**Tests:** `netlabtest` mit echtem DEV-Kern (neu, `npm run godot:netlabtest`, auch in `npm run godot:coretest`,
5 Prüfungen: Labor-Laptop öffnet das Labor mit Arbeitsfläche, Trefferflächen und Seitenleiste, Gerät aus der
Palette, **Gerät mit der Maus verschieben** (Godot-Eingabeereignisse auf der Fläche), Esc).
Bild: `docs/screenshots/godot-g5d/netzwerklabor.png`.

Als Nächstes: PC-Montage (Abschnitt 41).

## 41. G5d (Teil 3) – PC-Montage (abgeschlossen 01.12.2026)

Die PC-Montage (`src/ui/pcbuild/PcBuilder.ts`: Hardware, BIOS, Betriebssystem, Treiber, Updates, Funktionstest)
läuft ebenfalls als Klasse im Kern (`core.panelOpen('pcbuild')`).
- Die Aktionen, die im Hauptspiel `Game.ts` erledigt (PC fertigstellen mit Note, XP und Reputation; Kundengerät
  zurückgeben bzw. Desktop-Reparatur abschließen), stehen gleichlautend in der Brücke. „Zum Großhandel“ schließt die
  Montage, die Momentaufnahme meldet `goto: 'wholesale'`, und Godot öffnet das Firmenmenü im Bereich Großhandel.
- Die **3D-Vorschau** des Hauptspiels braucht WebGL und existiert im Kern nicht (das Modell entsteht dort mit
  einfachen Materialien und wird nicht übertragen). An ihrer Stelle zeigt Godot die eingebauten Teile je Steckplatz und
  den Leistungsbedarf. Eine eigene 3D-Vorschau in Godot (Teile als Modelle im Gehäuse) ist eine spätere Verbesserung.
- Bedienpunkte: „PC-Montage öffnen“ am Montageplatz der Werkstatt, Montageplatz 2 auf der Werkbank im Anbau (G4b).
- Spalten übersetzen jetzt das ganze Kindelement (Sonderregeln wie die Teileliste greifen auch in Spalten).

**Tests:** `pcbuildtest` mit echtem DEV-Kern (neu, `npm run godot:pcbuildtest`, auch in `npm run godot:coretest`,
6 Prüfungen: Bedienpunkt, Fenster mit Teileliste statt WebGL-Hinweis, PC-Bau beginnen, Arbeitsschritte,
„Zum Großhandel“ → Firmenmenü, Esc). Bild: `docs/screenshots/godot-g5d/pc_montage.png`.

Als Nächstes: Charakter-Editor (Abschnitt 42).

## 42. G5e (Teil 2) – Charakter-Editor (abgeschlossen 01.12.2026)

Der Charakter-Editor des Hauptspiels (`src/ui/avatar/AvatarEditor.ts`) baut seine 3D-Vorschau zwingend mit WebGL
und läuft daher nicht über die Brücke. Er ist **nativ in Godot** nachgebaut – die Regeln bleiben im Kern:
- **Kern (`core/avatarView.ts`):** `core.avatarEditor(look)` liefert die Abschnitte und Zeilen (Auswahl mit Name und
  Sperre „ab Stufe n“, Farbfelder, Hautton/Augenfarbe, Gesicht 1–6, Größe in cm, Firmenlogo), den Status
  (`lockedReason`), ob gespeichert werden darf, Ausdrücke und Vorschau-Bewegungen. `core.avatarSet`/`avatarStep`
  ändern ein Feld (Statur „weiblich“ setzt den Bart zurück), `core.avatarRandom`/`avatarDefault` wie „Zufällig“
  und „Standard“. Gespeichert wird über `store.setAvatar` (prüft gesperrte Kleidung wie im Hauptspiel).
- **Godot (`godot/scripts/ui/avatar_editor.gd`):** Optionen links, rechts eine eigene kleine 3D-Welt (SubViewport)
  mit dem **Menschen aus G8** (`Human.create(look)`), Bühne, Licht; mit der Maus drehbar; Bewegungen (Stehen, Gehen,
  Rennen, Sitzen, Telefonieren, Tragen, Winken, Daumen hoch, Feiern, Nachdenken) und Ausdrücke. Geöffnet über
  **Pausemenü → „Charakter anpassen“**; Esc/Abbrechen kehrt ins Pausemenü zurück.

**Tests:** `avatartest` mit echtem DEV-Kern (neu, `npm run godot:avatartest`, auch in `npm run godot:coretest`,
7 Prüfungen: Knopf im Pausemenü, Editor mit Optionen und Vorschau-Figur, Frisur weiterschalten, Statur-Regel,
gesperrter Mantel sperrt Speichern, Bewegung „Winken“, Speichern im Spielstand).
Bild: `docs/screenshots/godot-g5e/charakter_editor.png`.

**G5 ist damit abgeschlossen** (G5a Oberfläche der Welt, G5b NexOS, G5c Firmenmenü, G5d Server-Manager,
Netzwerk-Labor, PC-Montage, G5e Keller-Oberfläche, Charakter-Editor). Offen als Verbesserung: eigene 3D-Vorschau der
PC-Montage in Godot; die Spielfigur in der Welt übernimmt das gespeicherte Aussehen noch nicht (Figur der G3-Steuerung). (Beides seit G12 erledigt, Abschnitt 44.)
Als Nächstes laut Reihenfolge: **G11 · Performance**, danach **G12 · Umstellung**.

## 43. G11 – Performance (02.12.2026)

**Messverfahren.** `--benchmark` misst jetzt **alle sechs Szenarien** aus Abschnitt 15: die bisherigen Blickpunkte
(Empfang, Flur, Eingang, Parkplatz, Straße, Kreuzung, Überblick) plus **Passanten** (Ladenzeile),
**Wohnsiedlung** (Straße, von oben), **Wohnung innen** (geladener Innenraum) und **Nacht** (Straße, Siedlung um
23 Uhr). Je Blickpunkt: FPS, schlechtester Frame, **GPU-Zeit** und **CPU-Renderzeit** des Viewports
(`viewport_get_measured_render_time_gpu/cpu`), Draw Calls, Dreiecke. `--benchprofile` blendet Teilbereiche der Welt
nacheinander aus und misst GPU-Zeit und Dreiecke (Ursachenanalyse).

**Befund (AMD-Radeon-iGPU, 1280×720, ohne VSync).** Die Welt ist **GPU-gebunden**: Die GPU-Zeit macht fast die ganze
Bildzeit aus, die CPU-Renderzeit liegt bei 2–3 ms. (`TIME_PROCESS` misst in Godot die ganze Bildzeit – ein erster
Versuch, daraus Skriptlast abzuleiten, war deshalb falsch.) Im Empfang wurden Vegetation (≈ 0,48 Mio. Dreiecke),
Verkehr (≈ 0,6 Mio.) und Stadt hinter den Wänden mitgezeichnet; die Sonnenschatten kosten ≈ 9 ms.

| Szenario | Niedrig | Mittel | Hoch |
|---|---|---|---|
| Empfang | 37,7 FPS · 17 ms GPU | 20,9 · 40 | 12–15 · 70–79 |
| Flur | 27,4 · 25 | 19,9 · 47 | 9–12 · 82–106 |
| Straße | 32,5 · 23 | 21,9 · 40 | 10–14 · 72–97 |
| Passanten | 53,5 · 12 | 33,9 · 28 | 12–21 · 62–76 |
| Wohnsiedlung | 42,2 · 16 | 26,4 · 37 | 9–14 · 87–108 |
| Wohnung | 54,9 · 12 | 32,6 · 30 | 11–16 · 68–82 |
| Nacht Straße | 38,6 · 17 | 27,8 · 35 | 9–15 · 81–102 |
| Nacht Siedlung | 45,1 · 15 | 24,8 · 38 | 9–14 · 78–102 |

Die FPS auf der iGPU schwanken zwischen Messreihen um bis zu 30 % (Wärme, Hintergrund) – unveränderte Blickpunkte
lagen in einer späteren Reihe ebenso viel niedriger. Verlässlich vergleichbar sind Dreiecke und Draw Calls.

**Umgesetzt**
- **Patches nur mit geänderten Teilbereichen** (`core/sync.ts`): Der Vergleich per Referenz griff nie, weil
  `snapshot()` stets tief kopiert – jeder Patch trug den ganzen Spielstand. Jetzt wird je Teilbereich der JSON-Text
  verglichen (erkennt auch direkte Änderungen an Objekten). Neues Spiel, laufende Uhr: **27,5 → 2,9 KB/s**,
  **34 → 2,4 Teilbereiche** je Patch; mit wachsendem Spielstand entsprechend mehr. Kerntest prüft die Patchgröße.
  (Die Oberflächen in Godot zeichnen ohnehin nur bei inhaltlicher Änderung neu, G5b.) Weil die Uhr-Angaben
  (Spieltempo, läuft/steht) mit den Patches reisen, sendet der Kern auch dann einen Patch ohne Teilbereiche, wenn
  sich nur die Uhr geändert hat – sonst kam „Spieltempo ×2“ in Godot nicht mehr an (gefunden vom `uicoretest`). Das
  Protokoll-Schema (`shared/schemas/protocol.schema.json`) erlaubt dafür Patches ohne Teilbereiche (rev bleibt gleich).
- **Verdecker Firmengebäude** (`world_builder.gd`): alle massiven Wandstücke ab 0,4 m (ohne Fenster und Durchgänge)
  plus Dach als ein `ArrayOccluder3D`. Flur −17 % Dreiecke/−24 % Draw Calls, Empfang −8 % Draw Calls.
- **Verdecker je Wohnhaus** (`residential.gd`): Quader bis zur Traufe; aus, solange der Innenraum geladen ist (man
  sieht durch die Fenster hinein). Wirkung gering (−2 % Dreiecke in der Siedlung) – die Blicke gehen meist entlang
  der Straße, und ein großer Teil der Dreiecke stammt aus dem Schattendurchgang, den Verdecker nicht verringern.
- **Voreinstellung beim ersten Start:** ohne gespeicherte Grafikeinstellungen auf integrierter Grafik „Niedrig“
  (gut spielbar, 27–66 FPS), sonst wie bisher „Mittel“.

**Offen (bewusst, nach Messung zu entscheiden):** Mesh-LOD für Fassaden und Wohnhäuser, NPC-LOD, Kachel-Streaming,
vorgebaute Szenen mit Lightmaps. Die Messwerte zeigen, dass auf der iGPU die Bildschirmeffekte und der Schattendurchgang
in „Hoch“ den Ausschlag geben; die Vergleichsmessung für das Ziel „≥ 60 FPS in Hoch“ gehört auf die RTX 5060
(Abschnitt 15) – dort entscheidet sich, welche der offenen Punkte nötig sind.

Als Nächstes: **G12 · Umstellung** (Paritätsliste, Launcher startet die Godot-Welt als einziges Fenster,
Release-Test).

## 44. G12 – Umstellung (abgeschlossen 04.12.2026)

**Das Spielfenster ist jetzt die Godot-Welt.**
- **Launcher** (`desktop/launcher/launcher.gd`): Updates prüfen → Spielkern (unsichtbar) → **Godot-Welt** aus
  `app\welt\welt.pck`, gestartet mit derselben signierten Godot-Laufzeit wie der Launcher
  (`--main-pack … -- --core-port --core-token`). Schließt der Spieler die Welt, speichert der Kern und beendet sich.
- **Rückfall für eine Version:** die bisherige Oberfläche im Edge-App-Fenster (Three.js) – mit `ITCS.exe -- --web`,
  einer leeren Datei `web.txt` neben `ITCS.exe` oder automatisch, wenn die Welt fehlt.
- **Release** (`scripts/release-windows.mjs`, Schritt 2b): Godot-Projekt importieren und als `app\welt\welt.pck`
  exportieren; Lizenzhinweise (Poly-Haven-Texturen) und Voraussetzungen (Vulkan/Direct3D 12) in der Liesmich-Datei.
  `release-test` prüft die Welt im Paket (> 10 MB) und den Selbsttest des Launchers.
- **Entwicklung** (`scripts/dev-supervisor.mjs`): Standard-Spielfenster ist die Godot-Welt; `--web` öffnet das
  Browserfenster.
- **Kern:** Ein Godot-Client zählt als Oberfläche (der Kern bleibt mit `ITCS_EXIT_WITH_UI=1` am Leben, solange die
  Welt verbunden ist); Testclients zählen nicht.
- **Spielstand exportieren/importieren** im Pausemenü (`core.exportSave` / Import mit Prüfung), wie im Hauptspiel.

**Lücken der Paritätsliste geschlossen**
- **Büro-Stationen über die Info-Brücke** (`core/officeInfo.ts`): Die Info-Fenster des Hauptspiels
  (`openInfo` in `src/world/rooms/interact.ts` usw.) laufen unverändert im Kern. Während eines Aufrufs von
  `core.officeInteract(station, arg)` werden die Bus-Ereignisse `ui:open-info` und `ui:open-pcbuild/netlab/server/
  underground` mitgeschnitten und als Ergebnis zurückgegeben; die Aktions-Funktionen bleiben im Kern unter einer
  Nummer und werden mit `core.infoAction(n, werte)` ausgelöst. Fenster, die der Kern später von sich aus öffnet
  (z. B. nach einem `setTimeout`), kommen als Ereignis `info` bzw. `open` (Protokoll-Schema erweitert).
  Godot zeigt sie in einem Info-Fenster (`godot/scripts/ui/info_panel.gd`: Abschnitte, Felder, Knöpfe,
  Lernkasten „LERNEN · Thema“).
- **Stationen** (`godot/scripts/world/office_stations.gd`): Empfangs-PC, Kaffeemaschine (Tempo-Schub wie im
  Hauptspiel), Besucher, freie Arbeitsplätze, Zieltafel, Drucker, Diagnose-PC (Teil wählen → Test), Teile am
  Prüfstand, offenes Kundengerät, Alt-PCs, Netzwerk-Labor (Router, Switch, Laptop mit **F – Topologie**, Access Point,
  Rack, Konsole, Netzwerkdosen, Racks), Serverraum (USV, Klima, Monitoring, **Ausweisleser** öffnet/sperrt die
  Serverraumtür über den Spielstand), Schubladen, Ersatzteillager mit **Lieferung einlagern**, Lieferkarton,
  Personal (Gespräch, **F – Personalakte**), **Paketstation** in der Gewerbestraße.
- **Raumwechsel** meldet `store.trackVisit`/`store.setRoom` (Ziele und Statistik wie im Hauptspiel).
- **Werkstatt-Reparatur von Kundengeräten** (`godot/scripts/world/shop_device.gd`): Geräte aus der Geräteannahme
  liegen an der Empfangstheke, werden getragen und auf den Montageplatz gestellt. Wo ein Gerät liegt, meldet Godot
  dem Kern (`store.setItemLocation`: Welt/Hand) – Status und Regeln (`src/systems/repair/devices.ts`, z. B.
  „angenommen → Diagnose“ in der Werkstatt, „repariert → abholbereit“ am Empfang) bleiben im Kern. Montageplatz:
  „Kundengerät auf den Montageplatz stellen“ → „Kundengerät untersuchen“ (Gerätekarte; Desktop-PCs gehen in die
  PC-Montage). **F** an einem Gerät zeigt die Gerätekarte.
- **Spielfigur mit gespeichertem Aussehen:** die Figur der Steuerung ist der Mensch aus G8 (`Human`) mit dem
  Aussehen aus dem Charakter-Editor, mit Geh-/Lauf-Bewegung.
- **3D-Vorschau der PC-Montage** (`core/pcModelView.ts`, `godot/scripts/world/pc_model.gd`): Der Kern baut das
  Modell mit derselben Funktion wie das Hauptspiel (`buildPcModel`) und schickt die Teile als Quader, Zylinder und
  Ringe mit Lage und Materialname (`core.pcModel`). Godot zeigt den PC am Montageplatz und als drehbare Vorschau
  (mit der Maus) im Montage-Fenster. Damit sind die in Abschnitt 41/42 offenen Punkte erledigt.

**Paritätsliste (Abschnitt 16)** – alle Punkte in Godot vorhanden: Neues Spiel/Spielstand laden (Kern),
Büro mit allen Stationen, alle Computer-Oberflächen (G5), Lager/Großhandel/Lieferungen, PC-Montage, Reparatur,
Diagnose, Netzwerklabor, Serverraum, Personal und Besucher, Fahren/GPS/Kundenbesuch/Laderaum (G7), Verkehr und
Passanten, Tag/Nacht, Keller-Geschäft/Nachteinbrüche/Wachen/Kameras (G9), Wohnsiedlung/Bewohner/Einbruch/Beute/
Festnahme, Inventar/Schnellzugriff/Paketstation, Datenträger-Analyse (NexOS), Speichern/Autosave, DEV-Werkzeuge nur
im DEV-Build, Release-Test grün.

**Tests:** `officetest` mit echtem DEV-Kern (neu, `npm run godot:officetest`, auch in `npm run godot:coretest`):
Stationen, Diagnose-Ablauf, Kaffee-Schub, Serverraum-Tür, Lieferung einlagern, F-Zweitaktion, Paketstation und
Kundengerät (Theke → Hand → Montageplatz → Gerätekarte, Lage jeweils im Kern geprüft). `avatartest` prüft die
Spielfigur, `pcbuildtest` die 3D-Vorschau. Kerntests (`tests/core.test.ts`): Info-Brücke (Stationen,
Diagnose, Flags, Kaffee, unbekannte Station), Godot-Client als Oberfläche. `scripts/godot-coretest.mjs --shots=DIR`
speichert Bilder. Bilder: `docs/screenshots/godot-g12/` (Info-Fenster Zieltafel, PC-Montage mit 3D-Vorschau,
Charakter-Editor).

**Die Portierung G0–G12 ist abgeschlossen.** Die Three.js-Oberfläche bleibt eine Version lang als Rückfall im Paket
und kann danach entfernt werden.

## 45. C1 – Figurenstil „toon“: Beispielcharakter (21.12.2026)

Ziel: stilisierte Cartoon-Menschen statt der halbrealistischen G8-Figuren (große ovale Köpfe, große Augen, einfache
Gesichter, schlanke Körper, flächige Materialien). Umgesetzt als **zweiter Stil im bestehenden System** – alle NPCs
entstehen weiter über `Human.create(look, seed)`, das `look`-Format, Spielstände, Kern, Animationen, Navigation und
NPC-LOD bleiben unverändert.

| Baustein | Änderung |
|---|---|
| `human.gd` | `Human.style()` / `set_style()`, Startparameter `--figuren=toon\|klassisch` (**Standard seit 21.12.2026: „toon“**, „klassisch“ als Vergleich). Stil „toon“: Körper 7 % kleiner, Proportionen über Knochenskalierung (Oberkörper, Bauch schmaler, Arme dünn und 8 % länger je Segment, Beine schlanker, Hände 15 % größer); Kopfteile über Zwischenknoten „Toon“ ×1,5 (Höhe ×1,68); Augäpfel mit Lidschlag, Mimik und Blick |
| `eyes.gdshader` (neu) | beide Augäpfel als **ein** Mesh: Iris, Pupille, Ober-/Unterlid je Ausdruck, Lidstrich, dunkle Kontur – nur Instanz-Parameter |
| `head_builder.gd` | `TOON_*`-Maße, `eyes_mesh()`, schlanker Hals, Knollennase, Brille vor den Augäpfeln mit Bügeln zum Ohr, leicht kantigere Kopfkugel; Kopf-Cache unterscheidet den Stil |
| `face.gdshader` | `f_toon`: keine gemalten Augen, Brauen/Mund/Wangen/Falten passend zu den Augäpfeln |
| `cloth.gdshader`, `head.gdshader` | `toon`: flächige Farben ohne feine Webstruktur |

**Leistung:** je Figur ein zusätzlicher Zeichenaufruf (Augen, ohne Schatten, bis 45 m sichtbar); Kopf etwas weniger
Dreiecke. Keine neuen Texturen.

**Bilder:** `docs/screenshots/figuren-toon/`. **Prüfen:** `npm run godot:figuren -- --out=ORDNER` bzw. `node scripts/godot.mjs --resolution 1280x720 --script res://scripts/tests/figur_showcase.gd -- --out=ORDNER`
(Beispielcharakter, Mimik, Vielfalt, Vergleich klassisch ↔ toon, Bewegung; `--check` headless).
`--peopletest` läuft mit beiden Stilen fehlerfrei (Körperbau-Prüfung berücksichtigt den schmaleren Stil).

**Offen:** weitere Kopfformen, Feinschliff der Körperform (der Rumpf stammt noch vom realistischen Modell);
Kleidung und Accessoires → Abschnitt 46.

## 46. C2 – Kleidung und Accessoires der Figuren (21.12.2026)

Ziel: mehr Abwechslung bei den NPCs. Bisher waren Oberteile in Godot nur **eingefärbte Körperregionen**. Kragen,
Krawatte, Knöpfe usw. des Three.js-Baukastens fehlten, ebenso drei Extras, die der Kern schon vergab (Kette,
Werkzeugtasche, Umhängetasche).

| Baustein | Änderung |
|---|---|
| `src/data/characters.ts` | Neue Werte: Oberteil `weste` (Steppweste, Ärmel = Zweitfarbe) und `kleid`, Hose `shorts`, Kopfbedeckung `bommelmuetze`, `schiebermuetze` und `stirnband`, Extra `kamera`. Neues Feld `neck` (`keins`/`schal`/`fliege`) mit `neckColor`; `normalizeLook` ergänzt beides bei älteren Spielständen. Rollen bekommen die neuen Teile **nach** ihren bisherigen Zufallswerten, so bleiben bestehende Figuren gleich: Jogger mit Stirnband/Shorts, Touristen mit Kamera/Shorts, Rentner mit Schiebermütze/Schal, Studenten mit Bommelmütze, Passantinnen mit Kleid, Geschäftsleute mit Fliege usw. |
| `core/avatarView.ts` | Avatar-Editor: Zeile „Am Hals“ mit Farbe. Die neuen Werte erscheinen automatisch in den Auswahllisten |
| `outfit.gd` (neu) | Aufsätze aus dem Kopf-Baukasten, starr an `DEF-spine.003` (Brust) und `DEF-spine.001` (Bauch). Je Oberteil: Kragen, Knopfleisten, Knöpfe, Brusttasche (Hemd), V-Ausschnitt, Revers und Krawatte (Anzug), Kapuze, Kordeln und Bauchtasche (Hoodie), Reißverschlüsse, Reflexstreifen (Warn-/Arbeitsjacke), Abzeichen, Stern und Funkgerät (Uniform), Steppnähte (Weste), Bündchen. Dazu das Firmenlogo und Rock- bzw. Kleidsaum. Accessoires: Kette, Schal, Fliege, Kamera mit Gurt, Umhängetasche mit Gurt, Werkzeugtasche. Die Maße stammen aus dem vermessenen Körpermodell (Vorder-/Rückseite und Breite je Höhe). Gurte verlaufen entlang der Oberfläche |
| `human.gd` | hängt die Aufsätze an, Farben für Weste, Kleid, Rock (Beine Haut unter dem Saum) und Shorts, Gürtel passend |
| `head_builder.gd` | Bommelmütze, Schiebermütze, Stirnband (Haare bleiben sichtbar) |

**Leistung:** je Figur höchstens zwei zusätzliche Zeichenaufrufe (Brust, Bauch). Beide nutzen das gemeinsame
Kopfmaterial, sind je Aussehen zwischengespeichert und bis 60 m sichtbar. Keine neuen Texturen.

**Bilder:** `docs/screenshots/figuren-kleidung/` (Oberteile vorn/hinten, Kopfbedeckungen, Extras). **Prüfen:**
`npm run godot:figuren -- --out=ORDNER` (neue Aufnahmen `kleidung_*`, `kopf_zubehoer`, `extras*`), `npm test`
(Test „C2“), `--peopletest`, `npm run godot:avatartest`.

**Offen:** Die Übergänge zwischen den Farbregionen des Körpers (Hals, Schulter, Taille) sind gezackt, weil die Region
je Dreieck flach gefärbt wird. Kragen und Bündchen verdecken das nur teilweise. Röcke sind starr am Bauch befestigt,
bei weiten Schritten kann ein Oberschenkel durchstechen. Der alte Three.js-Baukasten (`build.ts`) zeigt die neuen
Teile nicht.

## 47. C3 – Kopfformen der Figuren (21.12.2026)

Ziel: mehr Abwechslung bei den Gesichtern. Bisher hatten alle Figuren denselben ovalen Kopf, nur Gesicht,
Frisur und Bart unterschieden sie.

| Baustein | Änderung |
|---|---|
| `src/data/characters.ts` | Neues Feld `headShape`: `oval` (bisher, Standard), `rund`, `eckig` („Kantig“), `lang` („Länglich“), `birne` („Breiter Kiefer“), `herz` („Spitzes Kinn“). `normalizeLook` setzt bei älteren Spielständen `oval`. NPCs ziehen die Form als **letzten** Zufallswert, so bleiben alle übrigen Merkmale bestehender Figuren gleich (geprüft an `people.json`: 43 Figuren, sonst keine Änderung) |
| `core/avatarView.ts` | Avatar-Editor: Zeile „Kopfform“ unter „Körper & Gesicht“ |
| `head_builder.gd` | `shape_point` verformt den Kopf in Kopfkoordinaten: Breite und Tiefe je Höhe, Höhe vom Kinn aus gestreckt, bei „eckig“ werden die Diagonalen nach außen gedrückt. Die Verformung gilt für das ganze Kopf-Mesh, also auch für Haare, Bart, Brille und Kopfbedeckung. Deshalb passen Mützen und Hüte ohne eigene Anpassung. Normalen über die Jacobi-Matrix. Unterhalb des Kinns läuft die Wirkung aus (Hals, lange Haare). Gesichtsschale und Augäpfel gibt es je Form einmal: Die Schale wird mit verformt, bei den Augäpfeln wandert nur die Mitte mit, sie bleiben rund |
| `human.gd` | nimmt Gesichtsschale und Augen passend zur Kopfform |

**Leistung:** keine zusätzlichen Zeichenaufrufe. Die Verformung läuft einmal beim Bauen, das Ergebnis wird je
Aussehen zwischengespeichert. Höchstens sechs Gesichtsschalen und sechs Augen-Meshes.

**Bilder:** `docs/screenshots/figuren-kopfformen/` (maskulin, feminin, mit Kopfbedeckung, nah, seitlich; je Reihe von
rechts nach links oval, rund, eckig, lang, birne, herz). **Prüfen:** `npm run godot:figuren -- --out=ORDNER`
(Aufnahmen `kopfformen*`), `npm test` (Test „C3“), `--peopletest`, `npm run godot:avatartest`.

**Offen:** Der alte Three.js-Baukasten (`build.ts`) und der alte Three.js-Avatar-Editor kennen die Kopfformen nicht.
Alle Figuren starten im selben Moment mit dem ersten Lidschlag (nach 2 s), das fällt in der Vorschau-Bühne auf.

## 48. C4 – Cartoon-Rumpf der Figuren (21.12.2026)

Ziel: Der Oberkörper passt zum Cartoon-Kopf. Bisher zeigte der Rumpf die Muskeln des Menschenmodells
(Brustmuskeln, Rippen, Bauch). Frauen hatten zwei aufgesetzte Kugeln als Brust.

| Baustein | Änderung |
|---|---|
| `human_body.gd` | Zwei zusätzliche Körper-Meshes für den Stil „toon“: `toon_mesh` und `toon_mesh_w` (mit Brust). Eckpunkte, die am Rumpf hängen (Becken, Wirbel, Schultern innerhalb der Rumpfbreite), werden auf eine glatte Fläche gezogen. Deren Querschnitt ist eine Superellipse (Exponent 2,6) aus weichen Profilen für Vorder-, Rückseite und Breite je Höhe. Hals, Schulterkugeln, Arme und Beine bleiben, die Übergänge laufen weich aus. Feminin: die Brust als weiche Rundung, mit der Rumpffläche verschmolzen |
| `outfit.gd` | Profile `TOON_*` (Catmull-Rom statt linear, sonst zeichnen sich die Stützpunkte als Schattenkanten ab), `bust_front`. Die Kleidungsaufsätze rechnen im Stil „toon“ mit genau dieser Fläche, Kragen, Knöpfe und Gurte sitzen darum auf der Haut. Brustteile unterhalb von 1,29 m hängen als neues Teil „mitte“ am mittleren Wirbel (`DEF-spine.002`): Starr am Brustknochen sanken untere Knöpfe und Leisten beim Vorbeugen in die Haut |
| `head_builder.gd` | `split_below`: Teile nach Höhe auf zwei Meshes verteilen (für „mitte“) |
| `human.gd` | Körper-Mesh je Stil und Statur. Im Stil „toon“ keine aufgesetzte Brust mehr. Der mittlere Wirbel wird als Mittelwert von Bauch und Brust skaliert, sonst entsteht eine Wulst unter der Brust |
| `world_main.gd` (`--peopletest`) | Die Brustbreite wird über die ganze Knochenkette gemessen (Ausgleich am mittleren Wirbel) |
| `figur_showcase.gd` | Reihe „Rumpf“ (Statur × Körperform, vorn und seitlich), `--only=PRÄFIX` für einzelne Aufnahmen. Aufnahmen erst nach einem fertig gezeichneten Bild (vorher landete gelegentlich das alte Kamerabild in der Datei) |

**Leistung:** Der klassische Stil bleibt unverändert. Im Stil „toon“ gibt es je Figur höchstens einen zusätzlichen
Zeichenaufruf („mitte“, nur wenn ein Oberteil dort Knöpfe, Leisten oder Taschen hat). Die drei Körper-Meshes werden
einmal beim Laden gebaut und von allen Figuren geteilt.

**Bilder:** `docs/screenshots/figuren-rumpf/` (`vergleich`: links toon, rechts klassisch; `rumpf*`: Statur und
Körperform; `kleidung_nah2/3`: Knopfleisten, Reflexstreifen, Uniform auf dem neuen Rumpf). **Prüfen:**
`npm run godot:figuren -- --out=ORDNER [--only=rumpf]`, `--peopletest`, `--residentstest`, `--nighttest`.

**Offen:** Ganz außen an der Taille (Übergang zum Becken) und am Hals bleiben leichte Schattenkanten aus dem
Originalmodell. Die gezackten Farbgrenzen (siehe 46) behebt Abschnitt 49. Die Vorschau-Bühne braucht für alle 25
Aufnahmen rund 20 Sekunden; einzelne Läufe hingen dagegen minutenlang (Ursache nicht geklärt, vermutlich ein verdecktes
Fenster, in dem Godot nicht zeichnet).

## 49. C5 – Glatte Farbgrenzen und versetzter Lidschlag (22.12.2026)

Ziel: saubere Kanten zwischen Haut und Kleidung. Bisher bekam jedes Dreieck die Farbregion eines seiner Eckpunkte,
Halsausschnitt, Ärmelenden, Hosenbund und Schuhränder verliefen darum im Zickzack.

| Baustein | Änderung |
|---|---|
| `cloth.gdshader` | `smooth_region`: Die Region wird je Pixel aus der Lage in der Ruhepose bestimmt (T-Pose, `CUSTOM0.xyz`). Schulter, Ellbogen und Handgelenk liegen bei festem x, Knie, Knöchel, Taille und Brust bei festem y, der Halsausschnitt folgt einer geschwungenen Linie (vorn tiefer). Die Werte sind an `mannequin.glb` vermessen und gelten nur für dieses Modell. Wirkt in beiden Stilen |
| `human.gd` | Der erste Lidschlag ist je Figur versetzt (0,8 bis 3,8 s nach dem Erscheinen). Vorher blinzelten gleichzeitig erzeugte Figuren im selben Moment |
| `figur_showcase.gd` | Aufnahme `rumpf_hals` (Halsausschnitt nah) |

**Leistung:** keine zusätzlichen Zeichenaufrufe oder Meshes, nur wenige Vergleiche je Pixel.

**Bilder:** `docs/screenshots/figuren-rumpf/` (`rumpf_hals`, `rumpf_nah`, `vergleich`, neu aufgenommen). **Prüfen:** wie 48.

Bündchen und Rockbund: siehe 50.

## 50. C6 – Bündchen und Rockbund auf dem Körper (22.12.2026)

Ziel: Bündchen steckten teilweise in der Hüfte, über dem Rock blitzte Haut durch. Ursache: Die Ringe hingen starr am
Bauchknochen und wurden mit ihm schmaler skaliert, die Haut dort folgt aber dem Becken. Gilt nur für den Stil „toon“.

| Baustein | Änderung |
|---|---|
| `cloth.gdshader` | Zwei neue Instanz-Parameter: `cuff` (Farbe und Höhe des Bunds) und `skirt` (Farbe der Oberschenkel bis zum Saum) |
| `outfit.gd` | `cuff()` liefert den Bund für Arbeits-, Strick-, Trainings- und Collegejacke, Weste und Mantel; die Ringe entfallen im Stil „toon“. Übrige Ringe (Reflexstreifen, Steppnähte, Taillenband) haben den Querschnitt des Cartoon-Rumpfs |
| `human.gd` | Setzt beide Parameter. Der Gürtel der Uniform kommt aus dem Shader (vorher lagen zwei übereinander) |
| `figur_showcase.gd` | Aufnahmen `kleidung_bund`, `kleidung_bund2` |

Oberschenkel, die bei weiten Schritten durch den starren Rock stechen (siehe 46), haben jetzt dessen Farbe und fallen
kaum noch auf. **Bilder:** `docs/screenshots/figuren-rumpf/`. **Prüfen:** wie 48.

## 51. C7 – Neue Frisuren der Figuren (22.12.2026)

Ziel: mehr Abwechslung bei den Köpfen. Zu den 9 Frisuren kommen 13 dazu: Stoppelschnitt, Halbglatze, Tolle, Igelfrisur,
Irokese, Afro, Dreadlocks, Pixie, Bob mit Pony, Lange Wellen, Zwei Zöpfe, Flechtzopf, Doppeldutt.

| Baustein | Änderung |
|---|---|
| `src/data/characters.ts` | `HairStyle`, `HAIR_STYLES` und Beschriftungen erweitert (im Avatar-Editor sofort wählbar). `newHairPool`: passende Frisuren nach Statur, Alter und Rolle; Irokese, Zöpfe und Doppeldutt tragen junge Figuren (Zöpfe auch Joggerinnen), Halbglatze keine jungen. Der CEO, VIPs und Obdachlose behalten ihre Frisur |
| `head_builder.gd` | Neue Grundkörper `strand` (Strähne entlang einer Kurve), `spike` (Haarstachel), `braid` (geflochtener Zopf mit Haargummi). Unter Kopfbedeckungen entfallen hohe Teile, Zöpfe und lange Strähnen bleiben sichtbar. Alle Frisuren folgen der Kopfform |
| `head_builder.gd` | Polizeimütze höher: Bisher ragte der Scheitel oben heraus |
| `build.ts` | Die alte Three.js-Ansicht zeigt für neue Frisuren die ähnlichste ältere |
| `figur_showcase.gd` | Aufnahmen `frisuren_*` (vorn, hinten, seitlich, mit Kopfbedeckung, klassischer Stil) |

Knapp die Hälfte der NPCs wechselt auf eine neue Frisur (in `people.json` 19 von 43). Gezogen wird sie nach allen anderen
Werten, Kleidung, Gesicht und Kopfform bleiben gleich.

**Leistung:** Haare bleiben Teil des zwischengespeicherten Kopf-Meshes, keine zusätzlichen Zeichenaufrufe.
Haarbüschel und Zopfknoten sind bewusst grob (`tuft`, 64 Dreiecke), damit die Köpfe der Passanten unter der Grenze von
6000 Dreiecken bleiben (`peopletest`).

**Bilder:** `docs/screenshots/figuren-frisuren/`. **Prüfen:** `npm test`, sonst wie 48.

## 52. C8 – Neue Bärte der Figuren (22.12.2026)

Ziel: mehr Abwechslung bei den Bärten. Zu den 4 Bärten kommen 10 dazu: Walrossbart, Zwirbelbart, Hufeisenbart,
Henriquatre, Unterlippenbart, Koteletten, Kinnriemen, Ziegenbart, Langer Vollbart, Geflochtener Bart.

| Baustein | Änderung |
|---|---|
| `src/data/characters.ts` | `BeardStyle`, `BEARDS` und Beschriftungen erweitert (im Avatar-Editor sofort wählbar). `newBeardPool`: passende Bärte nach Alter und Rolle. Der CEO, VIPs, Obdachlose und Jugendliche behalten ihren Bart, Frauen haben keinen |
| `head_builder.gd` | Bärte aus `strand`, `braid` und Schalen. Oberlippenbärte sitzen im Stil „toon“ tiefer (zwischen Nase und Mund), auch der Schnurrbart, der jetzt eine Schnurrbartform hat |
| `head_builder.gd` | Fehler behoben: `_capsule_geo` war nach innen gedreht. Schnurrbart, Pferdeschwanz und lange Haare waren dadurch falsch beleuchtet (zu dunkel) |
| `human.gd` | Bartschatten auch unter langem und geflochtenem Vollbart |
| `build.ts` | Die alte Three.js-Ansicht zeigt für neue Bärte den ähnlichsten älteren |
| `figur_showcase.gd` | Aufnahmen `baerte_*` (vorn, fröhlich schräg, klassischer Stil) |

NPCs mit Bart tragen zur Hälfte einen neuen, glatt Rasierte bleiben es meist (in `people.json` ändern sich 7 von 43).
Gezogen wird nach allen anderen Werten, das übrige Aussehen bleibt gleich.

**Leistung:** Bärte bleiben Teil des zwischengespeicherten Kopf-Meshes, keine zusätzlichen Zeichenaufrufe.

**Bilder:** `docs/screenshots/figuren-baerte/`. **Prüfen:** `npm test`, sonst wie 48.

## 53. C9 – Neue Brillen der Figuren (22.12.2026)

Ziel: mehr Abwechslung bei den Brillen. Zu den 3 Brillen kommen 11 dazu: Nickelbrille, Hornbrille, Katzenaugenbrille,
Randlose Brille, Browline-Brille, Lesebrille, Schutzbrille sowie mit getönten Gläsern Pilotenbrille, Runde Sonnenbrille,
Sportbrille, Herzbrille.

| Baustein | Änderung |
|---|---|
| `src/data/characters.ts` | `GlassesKind`, `GLASSES`, `SUNGLASSES` und Beschriftungen erweitert (im Avatar-Editor sofort wählbar). `newGlassesPool`: Sehbrillen werden zu Sehbrillen, Sonnenbrillen zu Sonnenbrillen; Schutzbrille für Bau und Handwerk, Lesebrille für Ältere, Sportbrille für Jogger. Der CEO, VIPs und Obdachlose behalten ihre Brille |
| `head_builder.gd` | `_glasses`: Rand (`rim`) und getöntes Glas mit Farbverlauf (`lens`, `_strip`) aus einem Umriss je Auge (`_lens_outline`), Steg, Bügel (`_temple`) am Kopf entlang bis zum Ohr |
| `head_builder.gd` | Fehler behoben: Im Stil „toon“ liefen die Bügel der alten Brillen durch die Augen quer übers Gesicht (falsches Vorzeichen) |
| `head_builder.gd` | Schutzhelm sitzt im Stil „toon“ höher, bisher verdeckte die Krempe die Augen |
| `build.ts` | Die alte Three.js-Ansicht zeigt für neue Brillen die ähnlichste ältere |
| `figur_showcase.gd` | Aufnahmen `brillen_*` (vorn, fröhlich schräg, klassischer Stil) |

In `people.json` ändern sich 10 Brillen. Gezogen wird nach allen anderen Werten, das übrige Aussehen bleibt gleich.

**Leistung:** Brillen bleiben Teil des zwischengespeicherten Kopf-Meshes, keine zusätzlichen Zeichenaufrufe.

**Bilder:** `docs/screenshots/figuren-brillen/`. **Prüfen:** `npm test`, sonst wie 48.
