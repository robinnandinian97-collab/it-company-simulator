class_name Vegetation
extends Node3D
## Vegetation der Godot-Welt (G6a, GRAPHICS_UPGRADE.md Abschnitt 24). Ersetzt die bisherigen Grundkörper (Zylinder +
## Kugel als Baum, grüner Quader als Hecke) und ergänzt Gras, Wildpflanzen, Sträucher, Beete und Pflanzkübel.
## Spiellogik ist nicht betroffen – nur Darstellung und (vereinfachte) Kollision.
##
## Daten (nur aus dem TypeScript-Export, Regel „Daten nur aus TypeScript“):
##   world.json        city.trees (Bäume in Blöcken/Parks), building.grounds.hedges (Firmenhecken), Blöcke, Wege
##   streetscape.json  trees (Straßenbäume „jung“/„laub“), frontHedges (Vorgartenhecken), Pflanzkübel, Schaufenster
## Weitere Pflanzungen (Parksträucher, Beete, Sträucher an Gebäuden, Kübel an Läden/Eingängen) werden daraus
## deterministisch abgeleitet (fester Zufallssamen je Ort) – jeder Start sieht gleich aus.
##
## Technik:
##   Bäume      6 Arten × 3 Varianten × 3 LOD; LOD 0/1 als Einzelobjekte mit Sichtweiten-Überblendung, LOD 2 als
##              MultiMesh je Variante (wenige Draw Calls für alle fernen Bäume); Kollision: Zylinder am Stamm
##   Hecken     je Hecke Laubkörper (bis Sichtweite) + Blattkarten (nur nah); Kollision: Quader
##   Sträucher  18 Varianten als MultiMesh, Entfernungsgrenze im Shader
##   Gras       mitwanderndes Halm-Raster (ein Draw Call), Rasenmaske der Stadt
##   Boden      Rasen-Shader mit Farbvariation, Erdrand zu Wegen, Laubstreu unter Bäumen

const STREETSCAPE_FILE := "res://data/streetscape.json"
## G9: Wohnsiedlung (Bäume, Hecken, Büsche, Rasenmaske)
const RESIDENTIAL_FILE := "res://data/residential.json"
const RESIDENTIAL_GEO_FILE := "res://data/residential_geo.json"
const MASK_RES := 0.5          # m je Pixel (Rasenmaske)
const SHADE_RES := 1.0         # m je Pixel (Schattenmaske)
const MASK_MARGIN := 40.0
## Kacheln der MultiMeshes (Sichtkegel- und Sichtweiten-Aussonderung je Kachel)
const SHRUB_CELL := 96.0
const TREE_CELL := 192.0

## Qualitätsstufen (Grafikoption „Vegetation“)
const QUALITY := {
	"niedrig": {"grass_r": 12.0, "grass_sp": 0.62, "wild_sp": 0.0, "lod0": 25.0, "lod1": 80.0, "cards": 25.0, "shrubs": 60.0, "shadows": false, "far_shadows": false},
	"mittel": {"grass_r": 20.0, "grass_sp": 0.52, "wild_sp": 1.8, "lod0": 35.0, "lod1": 110.0, "cards": 40.0, "shrubs": 90.0, "shadows": true, "far_shadows": false},
	"hoch": {"grass_r": 28.0, "grass_sp": 0.46, "wild_sp": 1.45, "lod0": 50.0, "lod1": 150.0, "cards": 60.0, "shrubs": 130.0, "shadows": true, "far_shadows": false},
	"ultra": {"grass_r": 40.0, "grass_sp": 0.4, "wild_sp": 1.2, "lod0": 75.0, "lod1": 210.0, "cards": 90.0, "shrubs": 180.0, "shadows": true, "far_shadows": true},
}

## Baumarten je Bezirk (Gewichte)
const DISTRICT_TREES := {
	"park": {"kastanie": 3, "linde": 3, "ahorn": 2, "birke": 2, "fichte": 2},
	"wohnen": {"birke": 3, "ahorn": 3, "linde": 2, "jung": 1, "fichte": 1},
	"siedlung": {"birke": 3, "ahorn": 3, "linde": 2, "fichte": 1},
	"geschaeft": {"linde": 4, "ahorn": 3, "jung": 2},
	"gewerbe": {"ahorn": 3, "linde": 3, "birke": 1},
	"firma": {"linde": 3, "ahorn": 2, "birke": 1},
	"": {"linde": 2, "ahorn": 2, "birke": 1},
}

var builder: WorldBuilder
var trees := TreeFactory.new()
var plants := PlantFactory.new()
var street: Dictionary = {}
var residential: Dictionary = {}
var residential_geo: Dictionary = {}
var quality := "mittel"
var view_distance := 520.0
var mats := {}

## Bäume: je Baum {lod0, lod1, pos}; LOD 2 als MultiMesh je Art/Variante
var tree_list: Array = []
var _lod2: Dictionary = {}          # "art:variante" → Array [Transform3D, Color]
var lod2_nodes: Array[MultiMeshInstance3D] = []
var hedge_cores: Array[MeshInstance3D] = []
var hedge_cards: Array[MeshInstance3D] = []
var bed_nodes: Array[MeshInstance3D] = []
var _shrubs: Dictionary = {}        # "art:variante" → Array [Transform3D, Color]
var shrub_nodes: Array[MultiMeshInstance3D] = []
var grass: MultiMeshInstance3D
var wild: MultiMeshInstance3D
var _grass_cfg := Vector2.ZERO
var _wild_sp := -1.0
var _spots: Array[Vector3] = []     # belegte Pflanzorte (Abstand neuer Pflanzungen), xz + Radius in y

var grass_mask: Image
var shade_mask: Image
var grass_tex: ImageTexture
var shade_tex: ImageTexture
var mask_origin := Vector2.ZERO
var mask_size := Vector2.ZERO
var stats := {"trees": 0, "tree_species": {}, "hedges": 0, "hedge_cards": 0, "shrubs": 0, "beds": 0, "planters": 0, "pots": 0, "tree_meshes": 0, "build_ms": 0, "lod0_triangles": 0}


## ---------------------------------------------------------------- Aufbau
func build(b: WorldBuilder) -> void:
	var t0 := Time.get_ticks_msec()
	name = "Vegetation"
	builder = b
	street = _load_json(STREETSCAPE_FILE)
	residential = _load_json(RESIDENTIAL_FILE)
	residential_geo = _load_json(RESIDENTIAL_GEO_FILE)
	_materials()
	_build_masks()
	_place_trees()
	_place_hedges()
	_place_planters()
	_place_pots()
	_place_parks()
	_place_foundation()
	_place_residential()
	_paint_shade()
	_commit_tree_lod2()
	_commit_shrubs()
	_finish_masks()
	_build_fields()
	stats.build_ms = Time.get_ticks_msec() - t0
	stats.tree_meshes = trees.stats.meshes
	stats.lod0_triangles = trees.stats.triangles_lod0
	stats.hedge_cards = plants.stats.hedge_cards
	stats.beds = plants.stats.beds


## Nach dem Zusammenfassen der Welt-Geometrie: Bodenmaterial ersetzen
func finish(geometry: Node) -> void:
	var g := geometry.get_node_or_null("batch_ground") as MeshInstance3D
	if g == null or not MaterialLibrary.enabled or not MaterialLibrary.has_set("sparse_grass"):
		return
	var m := ShaderMaterial.new()
	m.shader = load("res://scripts/vegetation/ground.gdshader")
	m.set_shader_parameter("grass_albedo", load(MaterialLibrary.map_path("sparse_grass", "diffn")))
	m.set_shader_parameter("grass_normal", load(MaterialLibrary.map_path("sparse_grass", "nor")))
	m.set_shader_parameter("grass_rough", load(MaterialLibrary.map_path("sparse_grass", "rough")))
	if MaterialLibrary.has_set("gravel_floor_02"):
		m.set_shader_parameter("soil_albedo", load(MaterialLibrary.map_path("gravel_floor_02", "diff")))
	m.set_shader_parameter("noise_tex", _noise_texture())
	_mask_params(m)
	g.material_override = m
	mats["ground"] = m


static func _load_json(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return {}
	var d: Variant = JSON.parse_string(f.get_as_text())
	return d if d is Dictionary else {}


func _shader_mat(path: String, params: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load(path)
	for k in params.keys():
		m.set_shader_parameter(k, params[k])
	return m


func _materials() -> void:
	var atlas := VegTextures.atlas()
	var leaf_params := {"atlas": atlas}
	mats["leaf"] = _shader_mat("res://scripts/vegetation/foliage.gdshader", leaf_params)
	mats["leaf_lod2"] = _shader_mat("res://scripts/vegetation/foliage.gdshader", {"atlas": atlas, "use_instance_custom": true, "min_dist": 120.0})
	mats["leaf_shrub"] = _shader_mat("res://scripts/vegetation/foliage.gdshader", {"atlas": atlas, "use_instance_custom": true, "max_dist": 110.0, "shrink_band": 14.0, "sway": 0.05})
	mats["leaf_hedge"] = _shader_mat("res://scripts/vegetation/foliage.gdshader", {"atlas": atlas, "sway": 0.03, "flutter": 0.012, "translucency": 0.3})
	mats["leaf_bed"] = _shader_mat("res://scripts/vegetation/foliage.gdshader", {"atlas": atlas, "sway": 0.05, "flutter": 0.015})
	var hedge_tex := VegTextures.hedge()
	mats["core"] = _shader_mat("res://scripts/vegetation/hedge_core.gdshader", {"leaves": hedge_tex})
	mats["core_shrub"] = _shader_mat("res://scripts/vegetation/hedge_core.gdshader", {"leaves": hedge_tex, "use_instance_custom": true, "max_dist": 110.0, "shrink_band": 14.0})
	# Rinde: Fototextur (CC0) für Laubbäume, gezeichnete Birkenrinde
	var bark_params := {"uv_scale": Vector2(1.0, 1.0)}
	if MaterialLibrary.has_set("bark_brown_02"):
		bark_params["albedo_tex"] = load(MaterialLibrary.map_path("bark_brown_02", "diff"))
		bark_params["normal_tex"] = load(MaterialLibrary.map_path("bark_brown_02", "nor"))
		bark_params["rough_tex"] = load(MaterialLibrary.map_path("bark_brown_02", "rough"))
	else:
		bark_params["albedo_tex"] = VegTextures.hedge()
		bark_params["tint"] = Color(0.35, 0.28, 0.22)
		bark_params["has_rough"] = false
	var birch_params := bark_params.duplicate()
	birch_params["albedo_tex"] = VegTextures.birch()
	birch_params["has_rough"] = false
	birch_params["normal_strength"] = 0.45
	birch_params["uv_scale"] = Vector2(1.6, 1.2)
	birch_params["tint"] = Color(1, 1, 1)
	mats["bark"] = _shader_mat("res://scripts/vegetation/bark.gdshader", bark_params)
	mats["birch"] = _shader_mat("res://scripts/vegetation/bark.gdshader", birch_params)
	var bark2 := bark_params.duplicate()
	bark2["use_instance_custom"] = true
	bark2["min_dist"] = 120.0
	var birch2 := birch_params.duplicate()
	birch2["use_instance_custom"] = true
	birch2["min_dist"] = 120.0
	mats["bark_lod2"] = _shader_mat("res://scripts/vegetation/bark.gdshader", bark2)
	mats["birch_lod2"] = _shader_mat("res://scripts/vegetation/bark.gdshader", birch2)
	plants.leaf_material = mats["leaf_hedge"]
	plants.core_material = mats["core"]
	plants.leaf_mm_material = mats["leaf_shrub"]
	plants.core_mm_material = mats["core_shrub"]


## ---------------------------------------------------------------- Masken
func _px(x: float, z: float, res: float) -> Vector2i:
	return Vector2i(int(floor((x - mask_origin.x) / res)), int(floor((z - mask_origin.y) / res)))


## Rechteck (Weltkoordinaten) in der Rasenmaske setzen (0 = kein Gras)
func _mask_rect(x0: float, z0: float, x1: float, z1: float, value := 0.0) -> void:
	var a := _px(minf(x0, x1), minf(z0, z1), MASK_RES)
	var b := _px(maxf(x0, x1), maxf(z0, z1), MASK_RES)
	var r := Rect2i(a, b - a + Vector2i.ONE).intersection(Rect2i(0, 0, grass_mask.get_width(), grass_mask.get_height()))
	if r.has_area():
		grass_mask.fill_rect(r, Color(value, value, value))


func is_lawn(x: float, z: float) -> bool:
	var p := _px(x, z, MASK_RES)
	if p.x < 0 or p.y < 0 or p.x >= grass_mask.get_width() or p.y >= grass_mask.get_height():
		return false
	return grass_mask.get_pixelv(p).r > 0.5


func _build_masks() -> void:
	var b: Dictionary = builder.city.bounds
	mask_origin = Vector2(float(b.minX) - MASK_MARGIN, float(b.minZ) - MASK_MARGIN)
	mask_size = Vector2(float(b.maxX) - float(b.minX) + MASK_MARGIN * 2.0, float(b.maxZ) - float(b.minZ) + MASK_MARGIN * 2.0)
	grass_mask = Image.create(int(mask_size.x / MASK_RES), int(mask_size.y / MASK_RES), false, Image.FORMAT_L8)
	grass_mask.fill(Color.WHITE)
	shade_mask = Image.create(int(mask_size.x / SHADE_RES), int(mask_size.y / SHADE_RES), false, Image.FORMAT_L8)
	shade_mask.fill(Color.BLACK)
	var city := builder.city
	var hw: float = float(city.roadWidth) / 2.0 + float(city.sidewalk)
	var nodes := {}
	for n in city.nodes:
		nodes[n.id] = n
		_mask_rect(float(n.x) - hw, float(n.z) - hw, float(n.x) + hw, float(n.z) + hw)
	for e in city.edges:
		var a: Dictionary = nodes[e.a]
		var c: Dictionary = nodes[e.b]
		if e.axis == "x":
			_mask_rect(float(a.x), float(a.z) - hw, float(c.x), float(a.z) + hw)
		else:
			_mask_rect(float(a.x) - hw, float(a.z), float(a.x) + hw, float(c.z))
	for bd in city.buildings:
		_mask_rect(bd.rect.minX, bd.rect.minZ, bd.rect.maxX, bd.rect.maxZ)
	for p in city.plots:
		_mask_rect(p.rect.minX, p.rect.minZ, p.rect.maxX, p.rect.maxZ)
	for p in city.parkPaths:
		_mask_rect(p.minX - 0.1, p.minZ - 0.1, p.maxX + 0.1, p.maxZ + 0.1)
	var g: Dictionary = builder.building.grounds
	var fp: Dictionary = builder.building.footprint
	_mask_rect(fp.minX - 0.2, fp.minZ - 0.2, fp.maxX + 0.2, fp.maxZ + 0.2)
	for k in ["forecourt", "lot", "driveway"]:
		var r: Dictionary = g[k]
		_mask_rect(r.minX, r.minZ, r.maxX, r.maxZ)
	_mask_rect(g.driveway.minX, g.driveway.minZ, g.driveway.maxX, g.lot.minZ)
	for hd in g.hedges:
		_mask_rect(hd.minX, hd.minZ, hd.maxX, hd.maxZ)
	for hd in street.get("frontHedges", []):
		_mask_rect(hd.rect.minX, hd.rect.minZ, hd.rect.maxX, hd.rect.maxZ)
	# G6: Parkplätze, Zufahrten, Paketstation
	for lot in street.get("parkingLots", []):
		_mask_rect(lot.rect.minX, lot.rect.minZ, lot.rect.maxX, lot.rect.maxZ)
	for d in street.get("driveways", []):
		_mask_rect(d.minX, d.minZ, d.maxX, d.maxZ)
	var ps: Dictionary = street.get("parcelStation", {})
	if not ps.is_empty():
		_mask_rect(ps.rect.minX - 0.3, ps.rect.minZ - 0.3, ps.rect.maxX + 0.3, ps.rect.maxZ + 1.8)
	# G9: Wohnsiedlung – Häuser, Garagen, Gartenhäuser, Zufahrten, Stellplätze, Terrassen, Wege, Spielplätze
	for h in residential.get("houses", []):
		_mask_rect(h.rect.minX - 0.2, h.rect.minZ - 0.2, h.rect.maxX + 0.2, h.rect.maxZ + 0.2)
		for k in ["drive", "parking", "garage", "shed", "terrace"]:
			if h.has(k):
				var r := res_rect(h.frame, h[k])
				_mask_rect(r.position.x - 0.1, r.position.y - 0.1, r.end.x + 0.1, r.end.y + 0.1)
	for pth in residential.get("paths", []):
		_mask_rect(pth.minX - 0.1, pth.minZ - 0.1, pth.maxX + 0.1, pth.maxZ + 0.1)
	for pg in residential.get("playgrounds", []):
		_mask_rect(pg.minX - 0.2, pg.minZ - 0.2, pg.maxX + 0.2, pg.maxZ + 0.2)


## Schattenmaske: weicher Kreis (Baumkrone, Strauch) – Wert = Maximum
func _shade_disc(x: float, z: float, r: float, strength: float) -> void:
	var c := _px(x, z, SHADE_RES)
	var rp := int(ceil(r / SHADE_RES))
	for yy in range(c.y - rp, c.y + rp + 1):
		for xx in range(c.x - rp, c.x + rp + 1):
			if xx < 0 or yy < 0 or xx >= shade_mask.get_width() or yy >= shade_mask.get_height():
				continue
			var d := Vector2(xx - c.x, yy - c.y).length() * SHADE_RES / r
			if d > 1.0:
				continue
			var v := strength * (1.0 - d * d)
			if v > shade_mask.get_pixel(xx, yy).r:
				shade_mask.set_pixel(xx, yy, Color(v, v, v))


var _shade_list: Array = []


func _paint_shade() -> void:
	for s in _shade_list:
		_shade_disc(s[0], s[1], s[2], s[3])


func _finish_masks() -> void:
	grass_mask.generate_mipmaps()
	shade_mask.generate_mipmaps()
	grass_tex = ImageTexture.create_from_image(grass_mask)
	shade_tex = ImageTexture.create_from_image(shade_mask)


func _mask_params(m: ShaderMaterial) -> void:
	m.set_shader_parameter("grass_mask", grass_tex)
	m.set_shader_parameter("shade_mask", shade_tex)
	m.set_shader_parameter("mask_rect", Vector4(mask_origin.x, mask_origin.y, 1.0 / mask_size.x, 1.0 / mask_size.y))


func _noise_texture() -> Texture2D:
	var n := FastNoiseLite.new()
	n.seed = 9001
	n.frequency = 0.02
	n.fractal_octaves = 4
	var img := n.get_seamless_image(256, 256)
	img.convert(Image.FORMAT_L8)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


## ---------------------------------------------------------------- Bäume
func _block_at(x: float, z: float) -> String:
	for bl in builder.city.blocks:
		var r: Dictionary = bl.rect
		if x >= float(r.minX) and x <= float(r.maxX) and z >= float(r.minZ) and z <= float(r.maxZ):
			return str(bl.district)
	return ""


static func _weighted(weights: Dictionary, h: int) -> String:
	var total := 0
	for v in weights.values():
		total += int(v)
	var pick := posmod(h, maxi(total, 1))
	for k in weights.keys():
		pick -= int(weights[k])
		if pick < 0:
			return k
	return weights.keys()[0]


func _tree_mesh(species: String, variant: int, lod: int) -> ArrayMesh:
	var key := "%s:%d:%d" % [species, variant, lod]
	if not _tree_cache.has(key):
		var lod2 := lod == 2
		trees.leaf_material = mats["leaf_lod2"] if lod2 else mats["leaf"]
		trees.bark_materials = {"brown": mats["bark_lod2" if lod2 else "bark"], "birch": mats["birch_lod2" if lod2 else "birch"]}
		_tree_cache[key] = trees.make(species, variant, lod)
	return _tree_cache[key]


var _tree_cache := {}


func _variation(rng: RandomNumberGenerator, base: Color) -> Color:
	var bright := rng.randf_range(0.88, 1.1)
	return Color(base.r * bright * rng.randf_range(0.94, 1.06), base.g * bright * rng.randf_range(0.96, 1.04), base.b * bright * rng.randf_range(0.9, 1.1), rng.randf())


func _place_trees() -> void:
	var list: Array = []
	for t in builder.city.trees:
		var h := hash(Vector2(float(t.x), float(t.z)))
		list.append({"x": float(t.x), "z": float(t.z), "s": float(t.s), "species": _weighted(DISTRICT_TREES.get(_block_at(t.x, t.z), DISTRICT_TREES[""]), h), "pit": false})
	for t in street.get("trees", []):
		var h := hash(Vector2(float(t.x), float(t.z)))
		var sp := "jung" if str(t.kind) == "jung" else ("linde" if h % 2 == 0 else "ahorn")
		list.append({"x": float(t.x), "z": float(t.z), "s": float(t.s), "species": sp, "pit": true})
	# G9: Bäume der Wohnsiedlung (Gärten, Grünhöfe)
	for t in residential.get("trees", []):
		var h := hash(Vector2(float(t.x), float(t.z)))
		list.append({"x": float(t.x), "z": float(t.z), "s": float(t.s) * 1.3, "species": ["ahorn", "birke", "kastanie", "linde", "jung"][posmod(h, 5)], "pit": false})
	for t in list:
		_add_tree(t)


func _add_tree(t: Dictionary) -> void:
	var species: String = t.species
	var sp: Dictionary = TreeFactory.SPECIES[species]
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(Vector2(t.x, t.z)) + 31
	var variant := rng.randi() % TreeFactory.VARIANTS
	# Maßstab der Weltdaten (bisheriger Baum: Krone ~6 m bei s = 1) auf die Artgröße abbilden
	var s: float = clampf(float(t.s), 0.5, 1.5) * rng.randf_range(0.9, 1.1)
	if species == "jung":
		s = clampf(float(t.s), 0.6, 1.1)
	var basis := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.93, 1.07), s))
	var xf := Transform3D(basis, Vector3(t.x, 0.0, t.z))
	var variation := _variation(rng, sp.tint)
	var lod0 := MeshInstance3D.new()
	lod0.mesh = _tree_mesh(species, variant, 0)
	lod0.transform = xf
	lod0.set_instance_shader_parameter("variation", variation)
	add_child(lod0)
	var lod1 := MeshInstance3D.new()
	lod1.mesh = _tree_mesh(species, variant, 1)
	lod1.transform = xf
	lod1.set_instance_shader_parameter("variation", variation)
	add_child(lod1)
	for n in [lod0, lod1]:
		(n as GeometryInstance3D).visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
	tree_list.append({"lod0": lod0, "lod1": lod1, "pos": Vector3(t.x, 0, t.z), "species": species})
	var key := "%s:%d:%d:%d" % [species, variant, int(floor(t.x / TREE_CELL)), int(floor(t.z / TREE_CELL))]
	if not _lod2.has(key):
		_lod2[key] = []
	(_lod2[key] as Array).append([xf, variation])
	# Kollision: Stamm als Zylinder
	var radius: float = float(sp.radius) * s * 1.1 + 0.05
	var cs := CollisionShape3D.new()
	var cyl := CylinderShape3D.new()
	cyl.radius = radius
	cyl.height = 3.0
	cs.shape = cyl
	cs.position = Vector3(t.x, 1.5, t.z)
	builder.body.add_child(cs)
	# Krone beschattet den Boden (Laubstreu, dunkleres Gras)
	var crown := float(sp.height) * s * (0.2 if sp.get("conifer", false) else 0.3)
	_shade_list.append([t.x, t.z, crown + 0.5, 0.85])
	_spots.append(Vector3(t.x, crown * 0.6, t.z))
	if t.pit:
		_tree_pit(t.x, t.z)
	stats.trees += 1
	stats.tree_species[species] = int(stats.tree_species.get(species, 0)) + 1


## Baumscheibe im Gehweg: Mulch mit Metallrahmen
func _tree_pit(x: float, z: float) -> void:
	var r := 0.7
	builder.kit.flat("mulch", x - r, z - r, x + r, z + r, 0.065)
	var k := builder.kit
	k.box("metal", x - r - 0.04, 0.0, z - r - 0.04, x + r + 0.04, 0.075, z - r + 0.02)
	k.box("metal", x - r - 0.04, 0.0, z + r - 0.02, x + r + 0.04, 0.075, z + r + 0.04)
	k.box("metal", x - r - 0.04, 0.0, z - r, x - r + 0.02, 0.075, z + r)
	k.box("metal", x + r - 0.02, 0.0, z - r, x + r + 0.04, 0.075, z + r)


func _commit_tree_lod2() -> void:
	for key: String in _lod2.keys():
		var parts := key.split(":")
		var list: Array = _lod2[key]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = _tree_mesh(parts[0], int(parts[1]), 2)
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, list[i][0])
			mm.set_instance_custom_data(i, list[i][1])
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Baeume_fern_" + key.replace(":", "_").replace("-", "m")
		mmi.multimesh = mm
		add_child(mmi)
		lod2_nodes.append(mmi)


## ---------------------------------------------------------------- Hecken
func _hedge_kind(h: int, height: float) -> String:
	if height < 0.75:
		return "buchs"
	return ["liguster", "liguster", "hainbuche", "eibe"][posmod(h, 4)]


func _place_hedges() -> void:
	var list: Array = []
	for hd in builder.building.grounds.hedges:
		list.append({"rect": Rect2(hd.minX, hd.minZ, hd.maxX - hd.minX, hd.maxZ - hd.minZ), "h": 0.9, "kind": "liguster", "collide": false})
	# G9: Hecken der Wohnsiedlung (Kollision liefert die Siedlung selbst)
	for hd in residential_geo.get("hedges", []):
		list.append({"rect": Rect2(float(hd[0]), float(hd[2]), float(hd[1]) - float(hd[0]), float(hd[3]) - float(hd[2])), "h": float(hd[4]), "kind": _hedge_kind(hash(Vector2(hd[0], hd[2])), float(hd[4])), "collide": false})
	for hd in street.get("frontHedges", []):
		var r: Dictionary = hd.rect
		var hh: float = float(hd.height)
		list.append({"rect": Rect2(r.minX, r.minZ, float(r.maxX) - float(r.minX), float(r.maxZ) - float(r.minZ)), "h": hh, "kind": _hedge_kind(hash(Vector2(r.minX, r.minZ)), hh), "collide": true})
	for e in list:
		var rect: Rect2 = e.rect
		var seed := hash(rect.position)
		var res := plants.hedge(rect, e.h, e.kind, seed)
		var rng := RandomNumberGenerator.new()
		rng.seed = seed
		var k: Dictionary = PlantFactory.HEDGE_KINDS[e.kind]
		var variation := _variation(rng, k.tint)
		var core := MeshInstance3D.new()
		core.mesh = res.core
		core.position = res.center
		core.set_instance_shader_parameter("variation", variation)
		add_child(core)
		hedge_cores.append(core)
		var cards := MeshInstance3D.new()
		cards.mesh = res.cards
		cards.position = res.center
		cards.set_instance_shader_parameter("variation", variation)
		cards.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
		add_child(cards)
		hedge_cards.append(cards)
		if e.collide:
			builder._collider(rect.position.x, 0.0, rect.position.y, rect.end.x, e.h, rect.end.y)
		_shade_list.append([rect.get_center().x, rect.get_center().y, maxf(rect.size.x, rect.size.y) * 0.5 + 0.6, 0.35])
		stats.hedges += 1


## ---------------------------------------------------------------- Sträucher (MultiMesh)
func _add_shrub(kind: String, x: float, z: float, y: float, rng: RandomNumberGenerator, scale := 1.0, collide := true) -> void:
	var variant := rng.randi() % PlantFactory.SHRUB_VARIANTS
	var key := "%s:%d:%d:%d" % [kind, variant, int(floor(x / SHRUB_CELL)), int(floor(z / SHRUB_CELL))]
	if not _shrubs.has(key):
		_shrubs[key] = []
	var s := scale * rng.randf_range(0.85, 1.15)
	var basis := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.9, 1.1), s))
	var base_tint := Color(1, 1, 1)
	match kind:
		"kugel":
			base_tint = Color(0.62, 0.8, 0.5)
		"strauch":
			base_tint = [Color(0.8, 0.95, 0.62), Color(0.95, 1.0, 0.7), Color(0.7, 0.78, 0.5)][rng.randi() % 3]
		"bluehstrauch":
			base_tint = Color(0.82, 0.95, 0.68)
	(_shrubs[key] as Array).append([Transform3D(basis, Vector3(x, y, z)), _variation(rng, base_tint)])
	_spots.append(Vector3(x, 0.8 * s, z))
	var h := PlantFactory.shrub_height(kind) * s
	if collide and h >= 0.95 and y < 0.1:
		var cs := CollisionShape3D.new()
		var cyl := CylinderShape3D.new()
		cyl.radius = 0.45 * s
		cyl.height = h
		cs.shape = cyl
		cs.position = Vector3(x, h * 0.5, z)
		builder.body.add_child(cs)
	if y < 0.1:
		_shade_list.append([x, z, 1.1 * s, 0.4])
	stats.shrubs += 1


func _commit_shrubs() -> void:
	var meshes := {}
	for key: String in _shrubs.keys():
		var parts := key.split(":")
		var list: Array = _shrubs[key]
		var mkey := parts[0] + ":" + parts[1]
		if not meshes.has(mkey):
			meshes[mkey] = plants.shrub(parts[0], int(parts[1]))
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.mesh = meshes[mkey]
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, list[i][0])
			mm.set_instance_custom_data(i, list[i][1])
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Straeucher_" + key.replace(":", "_").replace("-", "m")
		mmi.multimesh = mm
		add_child(mmi)
		shrub_nodes.append(mmi)


func _free_spot(x: float, z: float, r: float) -> bool:
	for s in _spots:
		if Vector2(s.x - x, s.z - z).length() < r + s.y:
			return false
	return true


## Pflanzkübel aus dem Straßenraum (Daten): Betonkübel mit Bepflanzung
func _place_planters() -> void:
	for f in street.get("furniture", []):
		if str(f.kind) != "planter":
			continue
		var r: Dictionary = f.rect
		var rng := RandomNumberGenerator.new()
		rng.seed = hash(Vector2(f.x, f.z)) + 5
		var x0: float = float(r.minX) + 0.05
		var z0: float = float(r.minZ) + 0.05
		var x1: float = float(r.maxX) - 0.05
		var z1: float = float(r.maxZ) - 0.05
		var h := 0.5
		_box_planter(x0, z0, x1, z1, h)
		var kinds := ["kugel", "lavendel", "bluehstrauch", "ziergras"]
		var kind: String = kinds[int(f.get("variant", 0)) % kinds.size()]
		_add_shrub(kind, float(f.x), float(f.z), h - 0.04, rng, 0.75 if kind != "kugel" else 0.9, false)
		builder._collider(x0, 0.0, z0, x1, h, z1)
		stats.planters += 1


func _box_planter(x0: float, z0: float, x1: float, z1: float, h: float, key := "planter") -> void:
	var k := builder.kit
	var w := 0.07
	k.box(key, x0, 0.0, z0, x1, h, z0 + w)
	k.box(key, x0, 0.0, z1 - w, x1, h, z1)
	k.box(key, x0, 0.0, z0 + w, x0 + w, h, z1 - w)
	k.box(key, x1 - w, 0.0, z0 + w, x1, h, z1 - w)
	k.flat("mulch", x0 + w, z0 + w, x1 - w, z1 - w, h - 0.06)


## Kübel an Schaufenstern, Kundeneingängen und am Firmeneingang
func _place_pots() -> void:
	var by_id := {}
	for bd in builder.city.buildings:
		by_id[bd.id] = bd
	for sf in street.get("shopfronts", []):
		var bd: Dictionary = by_id.get(sf.building, {})
		if bd.is_empty():
			continue
		var front := str(sf.front)
		var out := {"s": Vector2(0, -1), "n": Vector2(0, 1), "w": Vector2(-1, 0), "e": Vector2(1, 0)}.get(front, Vector2(0, -1)) as Vector2
		var fixed: float = sf.fixed
		for along in [float(sf.from) + 0.75, float(sf.to) - 0.75]:
			var p := Vector2(along, fixed) if front in ["s", "n"] else Vector2(fixed, along)
			p += out * 0.5
			_pot(p.x, p.y, hash(p))
	for plot in builder.city.plots:
		var e: Dictionary = plot.entrance
		var dir := Vector2(float(plot.parking[0].dirX), float(plot.parking[0].dirZ))
		var side := Vector2(-dir.y, dir.x)
		for s in [-1.0, 1.0]:
			var p: Vector2 = Vector2(e.x, e.z) + side * 1.9 * s - dir * 0.45
			_pot(p.x, p.y, hash(p))
	var ce: Dictionary = builder.building.grounds.entrance
	for s in [-1.0, 1.0]:
		_pot(float(ce.x) + 1.75 * s, float(ce.z) - 0.45, 77 + int(s))


func _pot(x: float, z: float, seed: int) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var hs := 0.24
	var h := 0.55
	_box_planter(x - hs, z - hs, x + hs, z + hs, h, "pot_dark")
	var kind: String = ["kugel", "ziergras", "lavendel", "kugel", "bluehstrauch"][rng.randi() % 5]
	_add_shrub(kind, x, z, h - 0.05, rng, 0.62 if kind != "kugel" else 0.7, false)
	builder._collider(x - hs, 0.0, z - hs, x + hs, h, z + hs)
	stats.pots += 1


## ---------------------------------------------------------------- Parks: Strauchgruppen und Beete
func _place_parks() -> void:
	for bl in builder.city.blocks:
		if str(bl.district) != "park":
			continue
		var r: Dictionary = bl.rect
		var rng := RandomNumberGenerator.new()
		rng.seed = hash(str(bl.id))
		var x0: float = float(r.minX) + 3.0
		var x1: float = float(r.maxX) - 3.0
		var z0: float = float(r.minZ) + 3.0
		var z1: float = float(r.maxZ) - 3.0
		# Beete an den Wegen
		var paths: Array = builder.city.parkPaths.filter(func(p: Dictionary) -> bool: return float(p.minX) < x1 and float(p.maxX) > x0 and float(p.minZ) < z1 and float(p.maxZ) > z0)
		for i in 5:
			if paths.is_empty():
				break
			var p: Dictionary = paths[rng.randi() % paths.size()]
			var along_x: bool = float(p.maxX) - float(p.minX) > float(p.maxZ) - float(p.minZ)
			var side := -1.0 if rng.randf() < 0.5 else 1.0
			var bed: Rect2
			var front := Vector2.ZERO
			if along_x:
				var cx := rng.randf_range(maxf(float(p.minX), x0) + 3.0, minf(float(p.maxX), x1) - 3.0)
				var cz: float = (float(p.maxZ) + 1.2 + 0.8) if side > 0 else (float(p.minZ) - 1.2 - 0.8)
				bed = Rect2(cx - 2.4, cz - 0.8, 4.8, 1.6)
				front = Vector2(0, -side)
			else:
				var cz := rng.randf_range(maxf(float(p.minZ), z0) + 3.0, minf(float(p.maxZ), z1) - 3.0)
				var cx: float = (float(p.maxX) + 2.0) if side > 0 else (float(p.minX) - 2.0)
				bed = Rect2(cx - 0.8, cz - 2.4, 1.6, 4.8)
				front = Vector2(-side, 0)
			if not _free_spot(bed.get_center().x, bed.get_center().y, 2.6) or not is_lawn(bed.get_center().x, bed.get_center().y):
				continue
			_flower_bed(bed, rng.randi(), front)
		# Strauchgruppen
		var groups := int((x1 - x0) * (z1 - z0) / 330.0)
		var kinds := {"strauch": 4, "bluehstrauch": 3, "kugel": 1, "ziergras": 2, "lavendel": 1, "farn": 1}
		for gi in groups:
			var cx := rng.randf_range(x0, x1)
			var cz := rng.randf_range(z0, z1)
			if not is_lawn(cx, cz) or _near_path(cx, cz, 2.2) or not _free_spot(cx, cz, 1.6):
				continue
			var kind := _weighted(kinds, rng.randi())
			var n := 2 + rng.randi() % 3
			for k in n:
				var a := rng.randf() * TAU
				var px := cx + cos(a) * rng.randf_range(0.0, 1.8)
				var pz := cz + sin(a) * rng.randf_range(0.0, 1.8)
				if not is_lawn(px, pz) or _near_path(px, pz, 1.4) or not _free_spot(px, pz, 0.6):
					continue
				_add_shrub(kind, px, pz, 0.0, rng)
		# Farne und Bodendecker unter den Parkbäumen (der Rasen-Shader ergänzt Efeu im Schatten)
		for t in tree_list:
			var pos: Vector3 = t.pos
			if pos.x < x0 or pos.x > x1 or pos.z < z0 or pos.z > z1 or rng.randf() > 0.5:
				continue
			for k in 2:
				var a := rng.randf() * TAU
				var px := pos.x + cos(a) * rng.randf_range(1.2, 2.6)
				var pz := pos.z + sin(a) * rng.randf_range(1.2, 2.6)
				if is_lawn(px, pz) and not _near_path(px, pz, 1.0):
					_add_shrub("farn", px, pz, 0.0, rng, 1.0, false)


func _near_path(x: float, z: float, d: float) -> bool:
	for p in builder.city.parkPaths:
		if x > float(p.minX) - d and x < float(p.maxX) + d and z > float(p.minZ) - d and z < float(p.maxZ) + d:
			return true
	return false


func _flower_bed(rect: Rect2, seed: int, front: Vector2) -> void:
	var k := builder.kit
	var x0 := rect.position.x
	var z0 := rect.position.y
	var x1 := rect.end.x
	var z1 := rect.end.y
	k.flat("mulch", x0, z0, x1, z1, 0.035)
	var w := 0.08
	k.box("curb", x0 - w, 0.0, z0 - w, x1 + w, 0.1, z0)
	k.box("curb", x0 - w, 0.0, z1, x1 + w, 0.1, z1 + w)
	k.box("curb", x0 - w, 0.0, z0, x0, 0.1, z1)
	k.box("curb", x1, 0.0, z0, x1 + w, 0.1, z1)
	_mask_rect(x0 - w, z0 - w, x1 + w, z1 + w)
	var res := plants.flower_bed(rect, seed, front)
	var mi := MeshInstance3D.new()
	mi.mesh = res.mesh
	mi.position = res.center
	(res.mesh as ArrayMesh).surface_set_material(0, mats["leaf_bed"])
	mi.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
	add_child(mi)
	bed_nodes.append(mi)
	_spots.append(Vector3(rect.get_center().x, maxf(rect.size.x, rect.size.y) * 0.5, rect.get_center().y))


## ---------------------------------------------------------------- Sträucher an Gebäuden
func _place_foundation() -> void:
	var kinds := {"kugel": 3, "strauch": 2, "bluehstrauch": 2, "ziergras": 1, "farn": 1, "lavendel": 1}
	for bd in builder.city.buildings:
		var type := str(bd.type)
		if type == "halle":
			continue
		var district := _block_at((float(bd.rect.minX) + float(bd.rect.maxX)) / 2.0, (float(bd.rect.minZ) + float(bd.rect.maxZ)) / 2.0)
		var chance := 0.5 if type in ["haus", "mehrfamilienhaus"] else 0.28
		var rng := RandomNumberGenerator.new()
		rng.seed = hash(str(bd.id)) + 11
		var r: Dictionary = bd.rect
		var sides := {"s": [Vector2(r.minX, r.minZ), Vector2(r.maxX, r.minZ), Vector2(0, -1)], "n": [Vector2(r.minX, r.maxZ), Vector2(r.maxX, r.maxZ), Vector2(0, 1)],
			"w": [Vector2(r.minX, r.minZ), Vector2(r.minX, r.maxZ), Vector2(-1, 0)], "e": [Vector2(r.maxX, r.minZ), Vector2(r.maxX, r.maxZ), Vector2(1, 0)]}
		for side: String in sides.keys():
			if side == str(bd.get("front", "")):
				continue
			var a: Vector2 = sides[side][0]
			var b: Vector2 = sides[side][1]
			var out: Vector2 = sides[side][2]
			var length := a.distance_to(b)
			var t := rng.randf_range(1.0, 3.0)
			while t < length - 1.0:
				if rng.randf() < chance:
					var p := a.lerp(b, t / length) + out * rng.randf_range(0.8, 1.1)
					if is_lawn(p.x, p.y) and is_lawn(p.x + out.x * 1.2, p.y + out.y * 1.2) and _free_spot(p.x, p.y, 0.5):
						_add_shrub(_weighted(kinds, rng.randi()), p.x, p.y, 0.0, rng, 0.9 if district != "park" else 1.0)
				t += rng.randf_range(1.6, 3.4)


## ---------------------------------------------------------------- Gras und Wildpflanzen
func _build_fields() -> void:
	var gm := ShaderMaterial.new()
	gm.shader = load("res://scripts/vegetation/grass.gdshader")
	_mask_params(gm)
	mats["grass"] = gm
	var wm := ShaderMaterial.new()
	wm.shader = load("res://scripts/vegetation/small_plants.gdshader")
	wm.set_shader_parameter("atlas", VegTextures.atlas())
	_mask_params(wm)
	mats["wild"] = wm
	grass = MultiMeshInstance3D.new()
	grass.name = "Gras"
	grass.material_override = gm
	grass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(grass)
	wild = MultiMeshInstance3D.new()
	wild.name = "Wildpflanzen"
	wild.material_override = wm
	wild.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(wild)
	_grass_mesh = plants.grass_clump()
	_wild_mesh = plants.small_plant()


var _grass_mesh: Mesh
var _wild_mesh: Mesh


func _grid(mesh: Mesh, radius: float, spacing: float) -> MultiMesh:
	var n := int(ceil(radius * 2.0 / spacing))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	var pts: Array[Vector3] = []
	for j in n:
		for i in n:
			var p := Vector3((i - n / 2) * spacing, 0.0, (j - n / 2) * spacing)
			if Vector2(p.x, p.z).length() <= radius + spacing:
				pts.append(p)
	mm.instance_count = pts.size()
	for i in pts.size():
		mm.set_instance_transform(i, Transform3D(Basis(), pts[i]))
	return mm


func _set_fields(radius: float, spacing: float, wild_spacing: float) -> void:
	if Vector2(radius, spacing) != _grass_cfg:
		_grass_cfg = Vector2(radius, spacing)
		grass.multimesh = _grid(_grass_mesh, radius, spacing)
		grass.custom_aabb = AABB(Vector3(-radius - 2.0, -1.0, -radius - 2.0), Vector3(radius * 2.0 + 4.0, 3.0, radius * 2.0 + 4.0))
		mats.grass.set_shader_parameter("radius", radius)
		mats.grass.set_shader_parameter("spacing", spacing)
	if wild_spacing != _wild_sp:
		_wild_sp = wild_spacing
		wild.visible = wild_spacing > 0.0
		if wild_spacing > 0.0:
			var wr := radius * 0.9
			wild.multimesh = _grid(_wild_mesh, wr, wild_spacing)
			wild.custom_aabb = AABB(Vector3(-wr - 2.0, -1.0, -wr - 2.0), Vector3(wr * 2.0 + 4.0, 3.0, wr * 2.0 + 4.0))
			mats.wild.set_shader_parameter("radius", wr)
			mats.wild.set_shader_parameter("spacing", wild_spacing)
	mats.wild.set_shader_parameter("radius", radius * 0.9)


## ---------------------------------------------------------------- Laufzeit
func _process(_delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	update_view(cam.global_position)


## Kameraposition für Entfernungs-LOD und mitwandernde Raster (auch von Tests aufrufbar)
func update_view(pos: Vector3) -> void:
	RenderingServer.global_shader_parameter_set(&"veg_view_pos", pos)
	if grass and _grass_cfg.y > 0.0:
		var sp := _grass_cfg.y
		grass.global_position = Vector3(snappedf(pos.x, sp), 0.0, snappedf(pos.z, sp))
	if wild and _wild_sp > 0.0:
		wild.global_position = Vector3(snappedf(pos.x, _wild_sp), 0.0, snappedf(pos.z, _wild_sp))


## Grafikoption „Vegetation“ und Sichtweite anwenden
func apply_quality(level: String, view_dist: float, normal_maps := true) -> void:
	if not QUALITY.has(level):
		level = "mittel"
	quality = level
	view_distance = view_dist
	var q: Dictionary = QUALITY[level]
	var d0: float = q.lod0
	var d1: float = minf(float(q.lod1), view_dist * 0.8)
	var far := view_dist * 0.85
	for t in tree_list:
		var l0: MeshInstance3D = t.lod0
		var l1: MeshInstance3D = t.lod1
		l0.visibility_range_end = d0
		l0.visibility_range_end_margin = 6.0
		l1.visibility_range_begin = d0
		l1.visibility_range_begin_margin = 6.0
		l1.visibility_range_end = d1
		l1.visibility_range_end_margin = 8.0
	for m in ["leaf_lod2", "bark_lod2", "birch_lod2"]:
		(mats[m] as ShaderMaterial).set_shader_parameter("min_dist", d1 + 4.0)
		(mats[m] as ShaderMaterial).set_shader_parameter("max_dist", far)
	var shadows := GeometryInstance3D.SHADOW_CASTING_SETTING_ON if q.shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for n in hedge_cards:
		n.visibility_range_end = q.cards
		n.visibility_range_end_margin = 8.0
		n.cast_shadow = shadows
	for n in hedge_cores:
		n.visibility_range_end = far
	for n in bed_nodes:
		n.visibility_range_end = q.shrubs
		n.visibility_range_end_margin = 10.0
		n.cast_shadow = shadows
	for m in ["leaf_shrub", "core_shrub"]:
		(mats[m] as ShaderMaterial).set_shader_parameter("max_dist", q.shrubs)
	for n in shrub_nodes:
		n.cast_shadow = shadows
		n.visibility_range_end = float(q.shrubs) + SHRUB_CELL * 0.75
	for n in lod2_nodes:
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if q.far_shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		n.visibility_range_end = far + TREE_CELL * 0.75
	if mats.has("ground"):
		(mats.ground as ShaderMaterial).set_shader_parameter("normal_strength", 1.0 if normal_maps else 0.0)
	_set_fields(q.grass_r, q.grass_sp, q.wild_sp)


## Zusammenfassung für Protokoll und Tests
func summary() -> String:
	return "%d Bäume %s · %d Hecken (%d Blattkarten) · %d Sträucher · %d Beete · %d Pflanzkübel · %d Töpfe · %d Baum-Meshes (LOD 0 bis %d Dreiecke) · %d ms" % [stats.trees, JSON.stringify(stats.tree_species), stats.hedges, stats.hedge_cards, stats.shrubs, stats.beds, stats.planters, stats.pots, stats.tree_meshes, stats.lod0_triangles, stats.build_ms]


## G9: Lokales Rechteck eines Siedlungshauses (u/v) → Weltrechteck (wie boxToRect in data/residential.ts)
static func res_rect(f: Dictionary, b: Dictionary) -> Rect2:
	var p := Vector2(float(f.cx) + float(f.ax) * float(b.u0) + float(f.ix) * float(b.v0), float(f.cz) + float(f.az) * float(b.u0) + float(f.iz) * float(b.v0))
	var q := Vector2(float(f.cx) + float(f.ax) * float(b.u1) + float(f.ix) * float(b.v1), float(f.cz) + float(f.az) * float(b.u1) + float(f.iz) * float(b.v1))
	return Rect2(minf(p.x, q.x), minf(p.y, q.y), absf(q.x - p.x), absf(q.y - p.y))


## G9: Büsche vor den Häusern der Wohnsiedlung (Plätze wie im Hauptspiel)
func _place_residential() -> void:
	for b in residential_geo.get("bushes", []):
		var rng := RandomNumberGenerator.new()
		rng.seed = hash(Vector2(b[0], b[1]))
		_add_shrub("bluehstrauch" if int(b[3]) == 1 else "strauch", float(b[0]), float(b[1]), 0.0, rng, 0.7, false)
