class_name GraphicsSettings
extends RefCounted
## Grafikeinstellungen (Phase 10, erweitert in G1 – GRAPHICS_UPGRADE.md): Voreinstellungen Niedrig / Mittel / Hoch /
## Ultra und Einzeloptionen. Gespeichert je PC in user://grafik.cfg (nicht im Spielstand). Startparameter
## --gfx=low|medium|high|ultra überschreibt die Voreinstellung (Tests, Leistungsmessung).
##
## Wirkung (angewendet von world_main/Atmosphere):
##   schatten         Sonnenschatten aus / 2 Kaskaden 60 m / 2 Kaskaden 120 m / 4 Kaskaden 200 m / 4 Kaskaden 300 m
##   texturen         Mipmap-Bias, anisotrope Filterung (2×/8×/16×), Oberflächenstruktur (Normal-/Rauheitskarten)
##   sichtweite       Kameraweite, Dunst, Ausblenden von Bäumen/Laternen/Schildern
##   beleuchtung      Umgebungsverdeckung (SSAO), indirektes Licht (SSIL), Anzahl echter Nachtlichter
##   reflexionen      Einfach (Himmel/Umgebung) / Hoch (Bildschirmreflexionen) / Ultra (SSR, mehr Schritte)
##   effekte          Glühen, Wolkendetail, Volumennebel (Ultra)
##   kantenglaettung  Aus / FXAA / SMAA / TAA / MSAA 2× / MSAA 4× – TAA + Renderauflösung < 100 % = FSR 2.2
##   aufloesung       Renderauflösung in % (darunter FSR-1- bzw. mit TAA FSR-2-Hochskalierung)
##   vegetation       Gras-Radius/-Dichte, Wildpflanzen, Detailstufen der Bäume, Blattkarten der Hecken, Sträucher (G6a)
##   verkehr          Anzahl KI-Fahrzeuge (wirkt beim nächsten Start)
##   passanten        Anzahl Passanten auf den Gehwegen (G8, wirkt sofort; wie graphicsProfile().npc.pedestrians)
## Anzeige (gehört nicht zur Voreinstellung): vsync, fps_limit, fps_anzeige.

const PATH := "user://grafik.cfg"
const PRESETS := ["niedrig", "mittel", "hoch", "ultra"]
const LEVELS := ["aus", "niedrig", "mittel", "hoch", "ultra"]
const PRESET_ALIASES := {"low": "niedrig", "medium": "mittel", "high": "hoch", "ultra": "ultra"}

var preset := "mittel"
var schatten := "mittel"
var texturen := "mittel"
var sichtweite := "mittel"
var beleuchtung := "mittel"
var reflexionen := "einfach"
var effekte := "mittel"
var vegetation := "mittel"
var kantenglaettung := "smaa"
var aufloesung := 100
var verkehr := 50
var passanten := 12
var vsync := "an"
var fps_limit := 0
var fps_anzeige := "aus"

const OPTIONS := {
	"schatten": ["aus", "niedrig", "mittel", "hoch", "ultra"],
	"texturen": ["niedrig", "mittel", "hoch"],
	"sichtweite": ["niedrig", "mittel", "hoch", "ultra"],
	"beleuchtung": ["niedrig", "mittel", "hoch", "ultra"],
	"reflexionen": ["einfach", "hoch", "ultra"],
	"effekte": ["niedrig", "mittel", "hoch", "ultra"],
	"vegetation": ["niedrig", "mittel", "hoch", "ultra"],
	"kantenglaettung": ["aus", "fxaa", "smaa", "taa", "msaa2", "msaa4"],
	"aufloesung": [50, 67, 75, 85, 100],
	"verkehr": [0, 25, 50, 70, 90],
	"passanten": [0, 8, 12, 16, 22],
	"vsync": ["an", "aus", "adaptiv"],
	"fps_limit": [0, 30, 60, 120, 144],
	"fps_anzeige": ["aus", "an"],
}
## Anzeige-Optionen: gehören nicht zur Voreinstellung (ändern sie nicht in „benutzerdefiniert“)
const DISPLAY_KEYS := ["vsync", "fps_limit", "fps_anzeige"]
const LABELS := {
	"schatten": "Schatten", "texturen": "Texturen", "sichtweite": "Sichtweite", "beleuchtung": "Beleuchtung",
	"reflexionen": "Reflexionen", "effekte": "Effekte", "vegetation": "Vegetation", "kantenglaettung": "Kantenglättung",
	"aufloesung": "Renderauflösung (%)", "verkehr": "Verkehr (Fahrzeuge, ab Neustart)", "passanten": "Passanten",
	"vsync": "VSync", "fps_limit": "FPS-Begrenzung", "fps_anzeige": "FPS-Anzeige",
}
## Anzeigenamen der Werte im Menü (sonst der Wert selbst)
const VALUE_LABELS := {
	"fxaa": "FXAA", "smaa": "SMAA", "taa": "TAA", "msaa2": "MSAA 2×", "msaa4": "MSAA 4×",
	"einfach": "Einfach", "adaptiv": "Adaptiv",
}


## Voreinstellung übernehmen (Anzeige-Optionen bleiben)
func apply_preset(name: String) -> void:
	name = PRESET_ALIASES.get(name, name)
	if not name in PRESETS:
		name = "mittel"
	preset = name
	match name:
		"niedrig":
			schatten = "niedrig"; texturen = "niedrig"; sichtweite = "niedrig"; beleuchtung = "niedrig"; reflexionen = "einfach"
			effekte = "niedrig"; vegetation = "niedrig"; kantenglaettung = "fxaa"; aufloesung = 75; verkehr = 25; passanten = 8
		"mittel":
			schatten = "mittel"; texturen = "mittel"; sichtweite = "mittel"; beleuchtung = "mittel"; reflexionen = "einfach"
			effekte = "mittel"; vegetation = "mittel"; kantenglaettung = "smaa"; aufloesung = 100; verkehr = 50; passanten = 12
		"hoch":
			schatten = "hoch"; texturen = "hoch"; sichtweite = "hoch"; beleuchtung = "hoch"; reflexionen = "hoch"
			effekte = "hoch"; vegetation = "hoch"; kantenglaettung = "taa"; aufloesung = 100; verkehr = 70; passanten = 16
		"ultra":
			schatten = "ultra"; texturen = "hoch"; sichtweite = "ultra"; beleuchtung = "ultra"; reflexionen = "ultra"
			effekte = "ultra"; vegetation = "ultra"; kantenglaettung = "taa"; aufloesung = 100; verkehr = 90; passanten = 22


func set_option(key: String, value: Variant) -> void:
	if not OPTIONS.has(key) or not OPTIONS[key].has(value):
		return
	set(key, value)
	if not key in DISPLAY_KEYS:
		preset = "benutzerdefiniert"


func get_option(key: String) -> Variant:
	return get(key)


static func value_label(value: Variant) -> String:
	if value is String:
		return VALUE_LABELS.get(value, (value as String).capitalize())
	if value is int and value == 0:
		return "Unbegrenzt"
	return str(value)


## Stufe als Zahl 0..4 (aus/niedrig/mittel/hoch/ultra)
static func rank(level: String) -> int:
	return maxi(0, LEVELS.find(level))


func load_file(path := PATH) -> void:
	var cf := ConfigFile.new()
	if cf.load(path) != OK:
		apply_preset(first_start_preset())
		return
	var saved := str(cf.get_value("grafik", "preset", "mittel"))
	apply_preset(saved if saved in PRESETS else "mittel")
	for key in OPTIONS.keys():
		var v: Variant = cf.get_value("grafik", key, get(key))
		if OPTIONS[key].has(v):
			set(key, v)
	# ältere Dateien (vor G1) kennen Reflexionen/Kantenglättung nicht: Werte der Voreinstellung bleiben
	preset = saved


## G11: Voreinstellung beim ersten Start (noch keine grafik.cfg): integrierte Grafik „Niedrig“ (gemessen auf einer
## AMD-iGPU: Niedrig 27–66 FPS, Mittel 20–34, Hoch 8–16 bei 1280×720), sonst „Mittel“
static func first_start_preset() -> String:
	return "niedrig" if RenderingServer.get_video_adapter_type() == RenderingDevice.DEVICE_TYPE_INTEGRATED_GPU else "mittel"


func save_file(path := PATH) -> void:
	var cf := ConfigFile.new()
	cf.set_value("grafik", "preset", preset)
	for key in OPTIONS.keys():
		cf.set_value("grafik", key, get(key))
	cf.save(path)


func to_dict() -> Dictionary:
	var d := {"preset": preset}
	for key in OPTIONS.keys():
		d[key] = get(key)
	return d


## ---------------------------------------------------------------- Abgeleitete Werte
func shadow_distance() -> float:
	return [0.0, 60.0, 120.0, 200.0, 300.0][rank(schatten)]


func shadow_splits() -> int:
	return 4 if rank(schatten) >= 3 else 2


func shadow_atlas() -> int:
	return [1024, 2048, 4096, 4096, 8192][rank(schatten)]


func view_distance() -> float:
	return {"niedrig": 260.0, "mittel": 520.0, "hoch": 900.0, "ultra": 1500.0}.get(sichtweite, 520.0)


func night_lights() -> int:
	return {"niedrig": 0, "mittel": 6, "hoch": 10, "ultra": 14}.get(beleuchtung, 6)


func normal_maps() -> bool:
	return texturen != "niedrig"


func mipmap_bias() -> float:
	return {"niedrig": 0.8, "mittel": 0.0, "hoch": -0.4}.get(texturen, 0.0)


func anisotropy() -> int:
	return {"niedrig": Viewport.ANISOTROPY_2X, "mittel": Viewport.ANISOTROPY_8X, "hoch": Viewport.ANISOTROPY_16X}.get(texturen, Viewport.ANISOTROPY_8X)


func ssao() -> bool:
	return rank(beleuchtung) >= 2


func ssil() -> bool:
	return rank(beleuchtung) >= 3


func ssr() -> bool:
	return reflexionen != "einfach"


func ssr_steps() -> int:
	return 64 if reflexionen == "ultra" else 32


func glow() -> bool:
	return rank(effekte) >= 2


func volumetric_fog() -> bool:
	return rank(effekte) >= 4


func cloud_octaves() -> int:
	return {"niedrig": 3, "mittel": 4, "hoch": 5, "ultra": 6}.get(effekte, 4)


func msaa() -> int:
	return {"msaa2": Viewport.MSAA_2X, "msaa4": Viewport.MSAA_4X}.get(kantenglaettung, Viewport.MSAA_DISABLED)


func screen_space_aa() -> int:
	return {"fxaa": Viewport.SCREEN_SPACE_AA_FXAA, "smaa": Viewport.SCREEN_SPACE_AA_SMAA}.get(kantenglaettung, Viewport.SCREEN_SPACE_AA_DISABLED)


func taa() -> bool:
	return kantenglaettung == "taa"


## Hochskalierung: volle Auflösung bilinear (ohne Wirkung), darunter FSR 1 bzw. mit TAA FSR 2.2 (ersetzt dann TAA)
func scaling_mode() -> int:
	if aufloesung >= 100:
		return Viewport.SCALING_3D_MODE_BILINEAR
	return Viewport.SCALING_3D_MODE_FSR2 if taa() else Viewport.SCALING_3D_MODE_FSR


func vsync_mode() -> int:
	return {"an": DisplayServer.VSYNC_ENABLED, "aus": DisplayServer.VSYNC_DISABLED, "adaptiv": DisplayServer.VSYNC_ADAPTIVE}.get(vsync, DisplayServer.VSYNC_ENABLED)
