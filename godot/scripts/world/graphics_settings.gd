class_name GraphicsSettings
extends RefCounted
## Grafikeinstellungen (Phase 10): Voreinstellungen Niedrig / Mittel / Hoch / Ultra und Einzeloptionen.
## Gespeichert je PC in user://grafik.cfg (nicht im Spielstand). Startparameter --gfx=low|medium|high|ultra
## überschreibt die Voreinstellung (Tests, Leistungsmessung).
##
## Wirkung (angewendet von world_main/Atmosphere):
##   schatten     Sonnenschatten aus / 2 Stufen 60 m / 2 Stufen 110 m / 4 Stufen 170 m / 4 Stufen 240 m + große Karte
##   texturen     Mipmap-Bias (schärfer/unschärfer), Oberflächenstruktur (Normal-/Rauheitskarten) ab Mittel
##   sichtweite   Kameraweite, Dunst, Ausblenden von Bäumen/Laternen/Schildern
##   beleuchtung  Umgebungsverdeckung (SSAO), indirektes Licht (SSIL), Anzahl echter Nachtlichter
##   effekte      Glühen, Bildschirmreflexionen (SSR), Kantenglättung, Volumennebel
##   aufloesung   Renderauflösung in % (darunter FSR-Hochskalierung)
##   verkehr      Anzahl KI-Fahrzeuge (wirkt beim nächsten Start)

const PATH := "user://grafik.cfg"
const PRESETS := ["niedrig", "mittel", "hoch", "ultra"]
const LEVELS := ["aus", "niedrig", "mittel", "hoch", "ultra"]
const PRESET_ALIASES := {"low": "niedrig", "medium": "mittel", "high": "hoch", "ultra": "ultra"}

var preset := "mittel"
var schatten := "mittel"
var texturen := "mittel"
var sichtweite := "mittel"
var beleuchtung := "mittel"
var effekte := "mittel"
var aufloesung := 100
var verkehr := 50

const OPTIONS := {
	"schatten": ["aus", "niedrig", "mittel", "hoch", "ultra"],
	"texturen": ["niedrig", "mittel", "hoch"],
	"sichtweite": ["niedrig", "mittel", "hoch", "ultra"],
	"beleuchtung": ["niedrig", "mittel", "hoch", "ultra"],
	"effekte": ["niedrig", "mittel", "hoch", "ultra"],
	"aufloesung": [50, 67, 75, 85, 100],
	"verkehr": [0, 25, 50, 70, 90],
}
const LABELS := {
	"schatten": "Schatten", "texturen": "Texturen", "sichtweite": "Sichtweite", "beleuchtung": "Beleuchtung",
	"effekte": "Effekte", "aufloesung": "Renderauflösung (%)", "verkehr": "Verkehr (Fahrzeuge, ab Neustart)",
}


## Voreinstellung übernehmen
func apply_preset(name: String) -> void:
	name = PRESET_ALIASES.get(name, name)
	if not name in PRESETS:
		name = "mittel"
	preset = name
	match name:
		"niedrig":
			schatten = "niedrig"; texturen = "niedrig"; sichtweite = "niedrig"; beleuchtung = "niedrig"; effekte = "niedrig"; aufloesung = 75; verkehr = 25
		"mittel":
			schatten = "mittel"; texturen = "mittel"; sichtweite = "mittel"; beleuchtung = "mittel"; effekte = "mittel"; aufloesung = 100; verkehr = 50
		"hoch":
			schatten = "hoch"; texturen = "hoch"; sichtweite = "hoch"; beleuchtung = "hoch"; effekte = "hoch"; aufloesung = 100; verkehr = 70
		"ultra":
			schatten = "ultra"; texturen = "hoch"; sichtweite = "ultra"; beleuchtung = "ultra"; effekte = "ultra"; aufloesung = 100; verkehr = 90


func set_option(key: String, value: Variant) -> void:
	if not OPTIONS.has(key) or not OPTIONS[key].has(value):
		return
	set(key, value)
	preset = "benutzerdefiniert"


func get_option(key: String) -> Variant:
	return get(key)


## Stufe als Zahl 0..4 (aus/niedrig/mittel/hoch/ultra)
static func rank(level: String) -> int:
	return maxi(0, LEVELS.find(level))


func load_file(path := PATH) -> void:
	var cf := ConfigFile.new()
	if cf.load(path) != OK:
		apply_preset("mittel")
		return
	apply_preset(str(cf.get_value("grafik", "preset", "mittel")) if str(cf.get_value("grafik", "preset", "mittel")) in PRESETS else "mittel")
	for key in OPTIONS.keys():
		var v: Variant = cf.get_value("grafik", key, get(key))
		if OPTIONS[key].has(v):
			set(key, v)
	preset = str(cf.get_value("grafik", "preset", preset))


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
	return [0.0, 60.0, 110.0, 170.0, 240.0][rank(schatten)]


func view_distance() -> float:
	return {"niedrig": 260.0, "mittel": 520.0, "hoch": 900.0, "ultra": 1500.0}.get(sichtweite, 520.0)


func night_lights() -> int:
	return {"niedrig": 0, "mittel": 6, "hoch": 10, "ultra": 14}.get(beleuchtung, 6)


func normal_maps() -> bool:
	return texturen != "niedrig"


func mipmap_bias() -> float:
	return {"niedrig": 0.8, "mittel": 0.0, "hoch": -0.4}.get(texturen, 0.0)
