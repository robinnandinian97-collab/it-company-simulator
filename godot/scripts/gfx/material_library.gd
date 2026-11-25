class_name MaterialLibrary
extends RefCounted
## Materialbibliothek (G2, GRAPHICS_UPGRADE.md): fotobasierte PBR-Texturen (Farbe, Normalkarte, Rauheit; CC0 von
## Poly Haven, siehe assets/textures/LIZENZEN.txt) für die Oberflächen der Welt. Projektion wie bisher über
## Welt-Triplanar-Mapping (die Geometrie hat keine UVs), Kachelgröße in Metern je Oberfläche.
##
## Rückfall: Fehlt ein Textursatz (oder ist die Bibliothek mit `enabled = false` abgeschaltet), liefert `apply` false
## und WorldKit nutzt die prozeduralen Rauschtexturen – kein leeres oder magentafarbenes Material.

const ROOT := "res://assets/textures/"

## Oberfläche → Textursatz, Kachelgröße (m), Tönung, Farbmodus:
##   photo   – Fotofarbe × Tönung (Holz, Asphalt, Dachziegel …)
##   neutral – farbneutrale Variante (<set>_diffn, scripts/tools/neutralize_textures.gd) × Tönung: Struktur vom Foto,
##             Farbe von uns (Rasen, Teppich, Pflaster)
##   flat    – keine Farbtextur, nur Relief und Rauheit (gestrichene Wände/Decken sind einfarbig)
## Optional "normal": Stärke des Reliefs (Standard 1.0); "macro": Größe (m) einer großflächigen Helligkeitsvariation,
## die das Kachelmuster großer Flächen (Rasen, Straße, Gehweg) aus der Entfernung aufbricht; "rough": feste Rauheit
## statt der Rauheitskarte (matte Wandfarbe).
const SURFACES := {
	"wall": {"set": "white_plaster_02", "scale": 2.0, "tint": Color("ece8e0"), "albedo": "flat", "normal": 0.6, "rough": 0.9},
	"wall_server": {"set": "white_plaster_02", "scale": 2.0, "tint": Color("c3c9d1"), "albedo": "flat", "normal": 0.6, "rough": 0.9},
	"ceiling": {"set": "plaster_grey_04", "scale": 1.5, "tint": Color("efeeea"), "albedo": "flat", "normal": 0.3, "rough": 0.95},
	"facade_company": {"set": "white_rough_plaster", "scale": 2.5, "tint": Color("dfe3e8"), "albedo": "flat", "normal": 0.8, "rough": 0.9},
	"roof": {"set": "gravel_embedded_concrete", "scale": 3.0, "tint": Color("8d9096")},
	"roof_tile": {"set": "clay_roof_tiles_02", "scale": 2.0, "tint": Color("ffffff")},
	"floor:wood": {"set": "laminate_floor_02", "scale": 2.0, "tint": Color("ffffff")},
	"floor:carpet": {"set": "dirty_carpet", "scale": 1.5, "tint": Color("646c77"), "albedo": "neutral"},
	"floor:carpetBlue": {"set": "dirty_carpet", "scale": 1.5, "tint": Color("40597d"), "albedo": "neutral"},
	"floor:epoxy": {"set": "painted_concrete_02", "scale": 3.0, "tint": Color("d6dade")},
	"floor:raised": {"set": "square_floor", "scale": 1.2, "tint": Color("c9ced5"), "albedo": "neutral"},
	"ground": {"set": "sparse_grass", "scale": 2.5, "tint": Color("5e7d3c"), "albedo": "neutral", "macro": 38.0},
	"road": {"set": "asphalt_02", "scale": 4.0, "tint": Color("ffffff"), "macro": 30.0},
	"walk": {"set": "large_square_pattern_01", "scale": 2.0, "tint": Color("ffffff"), "macro": 24.0},
	"paving": {"set": "concrete_pavers", "scale": 1.6, "tint": Color("b3ada2"), "albedo": "neutral", "macro": 24.0},
	"curb": {"set": "concrete_floor_01", "scale": 1.0, "tint": Color("ffffff")},
	"gravel": {"set": "gravel_floor_02", "scale": 1.5, "tint": Color("ffffff")},
	"furn_wood": {"set": "oak_veneer_01", "scale": 1.0, "tint": Color("ffffff")},
	"door_leaf": {"set": "oak_veneer_01", "scale": 1.0, "tint": Color("d9b48c")},
	"furn_fabric": {"set": "fabric_pattern_07", "scale": 0.4, "tint": Color("ffffff")},
	"trunk": {"set": "bark_brown_02", "scale": 1.0, "tint": Color("ffffff")},
	# G6a Vegetation: Rindenmulch in Beeten/Baumscheiben, Betonkübel, dunkle Pflanzgefäße
	"mulch": {"set": "bark_brown_02", "scale": 0.45, "tint": Color("7d6a58")},
	"planter": {"set": "concrete_floor_01", "scale": 1.0, "tint": Color("cfcac0")},
	"gutter": {"set": "concrete_pavers", "scale": 0.45, "tint": Color("8d8b86"), "albedo": "neutral"},
	"pot_dark": {"set": "concrete_floor_01", "scale": 0.8, "tint": Color("54585e")},
}

## Abschaltbar (Vergleichsbilder, Startparameter --pbr=aus)
static var enabled := true
static var _cache := {}


## Pfad einer Karte: <set>/<set>_<diff|nor|rough>_1k.jpg
static func map_path(set_name: String, kind: String) -> String:
	return ROOT + set_name + "/" + set_name + "_" + kind + "_1k.jpg"


static func has_set(set_name: String) -> bool:
	return ResourceLoader.exists(map_path(set_name, "diff"))


static func _tex(path: String) -> Texture2D:
	if _cache.has(path):
		return _cache[path]
	var t: Texture2D = load(path) if ResourceLoader.exists(path) else null
	_cache[path] = t
	return t


## Oberflächenschlüssel (z. B. „floor:wood“, „wall“) mit fotobasierten Karten belegen. `tint` (optional) ersetzt die
## Tönung aus SURFACES – z. B. für Stoffe in Möbelfarbe. Liefert false, wenn nichts angewendet wurde.
static func apply(m: StandardMaterial3D, surface: String, tint := Color(0, 0, 0, 0)) -> bool:
	if not enabled or not SURFACES.has(surface):
		return false
	var s: Dictionary = SURFACES[surface]
	var set_name: String = s.set
	if not has_set(set_name):
		return false
	var mode: String = s.get("albedo", "photo")
	if mode != "flat":
		var albedo := _tex(map_path(set_name, "diffn" if mode == "neutral" else "diff"))
		if albedo == null:
			return false
		m.albedo_texture = albedo
	m.albedo_color = tint if tint.a > 0.0 else s.tint
	var nor := _tex(map_path(set_name, "nor"))
	if nor != null:
		m.normal_texture = nor
		m.normal_enabled = WorldKit.use_normal_maps
		m.normal_scale = float(s.get("normal", 1.0))
	var rough := _tex(map_path(set_name, "rough"))
	if s.has("rough"):
		m.roughness = float(s.rough)
	elif rough != null:
		m.roughness_texture = rough
		m.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
		m.roughness = 1.0
	m.uv1_triplanar = true
	m.uv1_world_triplanar = true
	m.uv1_triplanar_sharpness = 4.0
	m.uv1_scale = Vector3.ONE / float(s.scale)
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	if s.has("macro"):
		# Detail-Ebene über eine zweite, viel größere Weltprojektion (UV2): weiche Helligkeitsflecken × Grundfarbe
		m.detail_enabled = true
		m.detail_blend_mode = BaseMaterial3D.BLEND_MODE_MUL
		m.detail_uv_layer = BaseMaterial3D.DETAIL_UV_2
		m.detail_albedo = _macro_tex()
		m.uv2_triplanar = true
		m.uv2_world_triplanar = true
		m.uv2_scale = Vector3.ONE / float(s.macro)
	m.set_meta("pbr_set", set_name)
	return true


## Großflächige, weiche Helligkeitsvariation 0,8–1,0 (Multiplizieren: Detail × Grundfarbe, ohne Verdopplung)
static func _macro_tex() -> Texture2D:
	if _cache.has("macro"):
		return _cache["macro"]
	var n := FastNoiseLite.new()
	n.seed = 4711
	n.frequency = 0.012
	n.fractal_octaves = 3
	var t := NoiseTexture2D.new()
	t.width = 256
	t.height = 256
	t.seamless = true
	t.noise = n
	var ramp := Gradient.new()
	ramp.set_color(0, Color(0.8, 0.8, 0.8))
	ramp.set_color(1, Color(1.0, 1.0, 1.0))
	t.color_ramp = ramp
	_cache["macro"] = t
	return t


## Alle Sätze der Bibliothek vorhanden? (Test)
static func missing_sets() -> Array:
	var out := []
	for s in SURFACES.values():
		if not has_set(s.set) and not s.set in out:
			out.append(s.set)
	return out
