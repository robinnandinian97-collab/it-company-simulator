class_name WorldKit
extends RefCounted
## Baukasten der Godot-Welt (Phase 4):
##  - Batcher: sammelt Quader, Flächen und Dächer je Material und erzeugt daraus EIN Mesh pro Material
##    (wenige Draw Calls statt tausender Einzelobjekte),
##  - Materialien: prozedural erzeugt (Putz, Fassaden mit Fensterraster, Asphalt, Pflaster, Rasen …),
##    Texturen über Welt-Triplanar-Projektion – keine UV-Koordinaten nötig, keine externen Dateien.

## ---------------------------------------------------------------- Batcher
class Batch:
	var verts := PackedVector3Array()
	var normals := PackedVector3Array()
	var indices := PackedInt32Array()

	## Godot: Vorderseite = Dreieck im Uhrzeigersinn. Die Reihenfolge wird an der gewünschten Normale n ausgerichtet,
	## damit Flächen nie versehentlich von hinten (unsichtbar) sind.
	func quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3) -> void:
		if (c - a).cross(b - a).dot(n) < 0.0:
			var t := b
			b = d
			d = t
		var i := verts.size()
		verts.append_array([a, b, c, d])
		normals.append_array([n, n, n, n])
		indices.append_array([i, i + 1, i + 2, i, i + 2, i + 3])

	func tri(a: Vector3, b: Vector3, c: Vector3, n: Vector3) -> void:
		if (c - a).cross(b - a).dot(n) < 0.0:
			var t := b
			b = c
			c = t
		var i := verts.size()
		verts.append_array([a, b, c])
		normals.append_array([n, n, n])
		indices.append_array([i, i + 1, i + 2])


var batches := {}      # Schlüssel → Batch
var materials := {}    # Schlüssel → Material


func _batch(key: String) -> Batch:
	if not batches.has(key):
		batches[key] = Batch.new()
	return batches[key]


## Quader von (x0,y0,z0) bis (x1,y1,z1); skip_bottom spart unsichtbare Unterseiten
func box(key: String, x0: float, y0: float, z0: float, x1: float, y1: float, z1: float, skip_bottom := true) -> void:
	if x1 - x0 <= 0.0005 or y1 - y0 <= 0.0005 or z1 - z0 <= 0.0005:
		return
	var b := _batch(key)
	# Seiten gegen den Uhrzeigersinn von außen gesehen (Godot: Vorderseite = gegen den Uhrzeigersinn)
	b.quad(Vector3(x0, y1, z1), Vector3(x1, y1, z1), Vector3(x1, y1, z0), Vector3(x0, y1, z0), Vector3.UP)
	if not skip_bottom:
		b.quad(Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y0, z1), Vector3(x0, y0, z1), Vector3.DOWN)
	b.quad(Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(x0, y1, z1), Vector3.BACK)
	b.quad(Vector3(x1, y0, z0), Vector3(x0, y0, z0), Vector3(x0, y1, z0), Vector3(x1, y1, z0), Vector3.FORWARD)
	b.quad(Vector3(x1, y0, z1), Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(x1, y1, z1), Vector3.RIGHT)
	b.quad(Vector3(x0, y0, z0), Vector3(x0, y0, z1), Vector3(x0, y1, z1), Vector3(x0, y1, z0), Vector3.LEFT)


## Waagerechte Fläche (Boden, Straße, Markierung) auf Höhe y
func flat(key: String, x0: float, z0: float, x1: float, z1: float, y: float) -> void:
	if x1 - x0 <= 0.0005 or z1 - z0 <= 0.0005:
		return
	_batch(key).quad(Vector3(x0, y, z1), Vector3(x1, y, z1), Vector3(x1, y, z0), Vector3(x0, y, z0), Vector3.UP)


## Satteldach über einem Rechteck; First entlang der längeren Seite, Giebeldreiecke an den Stirnseiten
func gable(key: String, wall_key: String, x0: float, z0: float, x1: float, z1: float, y: float, h: float) -> void:
	var b := _batch(key)
	var g := _batch(wall_key)
	var o := 0.35  # Dachüberstand
	if x1 - x0 >= z1 - z0:
		var zm := (z0 + z1) / 2.0
		var t0 := Vector3(x0 - o, y + h, zm)
		var t1 := Vector3(x1 + o, y + h, zm)
		b.quad(Vector3(x0 - o, y, z0 - o), Vector3(x1 + o, y, z0 - o), t1, t0, Vector3(0, zm - z0, -h).normalized())
		b.quad(Vector3(x1 + o, y, z1 + o), Vector3(x0 - o, y, z1 + o), t0, t1, Vector3(0, z1 - zm, h).normalized())
		g.tri(Vector3(x0, y, z1), Vector3(x0, y, z0), Vector3(x0, y + h, zm), Vector3.LEFT)
		g.tri(Vector3(x1, y, z0), Vector3(x1, y, z1), Vector3(x1, y + h, zm), Vector3.RIGHT)
	else:
		var xm := (x0 + x1) / 2.0
		var t0 := Vector3(xm, y + h, z0 - o)
		var t1 := Vector3(xm, y + h, z1 + o)
		b.quad(Vector3(x0 - o, y, z1 + o), Vector3(x0 - o, y, z0 - o), t0, t1, Vector3(-h, xm - x0, 0).normalized())
		b.quad(Vector3(x1 + o, y, z0 - o), Vector3(x1 + o, y, z1 + o), t1, t0, Vector3(h, x1 - xm, 0).normalized())
		g.tri(Vector3(x0, y, z0), Vector3(x1, y, z0), Vector3(xm, y + h, z0), Vector3.FORWARD)
		g.tri(Vector3(x1, y, z1), Vector3(x0, y, z1), Vector3(xm, y + h, z1), Vector3.BACK)


## Alle gesammelten Batches als MeshInstance3D an parent hängen; liefert die Anzahl der Meshes
func commit(parent: Node3D, cast_shadows := true) -> int:
	var count := 0
	for key in batches.keys():
		var b: Batch = batches[key]
		if b.verts.is_empty():
			continue
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = b.verts
		arrays[Mesh.ARRAY_NORMAL] = b.normals
		arrays[Mesh.ARRAY_INDEX] = b.indices
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		mesh.surface_set_material(0, material(key))
		var mi := MeshInstance3D.new()
		mi.name = "batch_" + key
		mi.mesh = mesh
		var flat_key: bool = key.begins_with("ground") or key.begins_with("road") or key.begins_with("mark") or key.begins_with("walk") or key.begins_with("floor") or key in ["glass", "paving", "gravel", "lamp", "ceiling", "screen", "led_green"]
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if (flat_key or not cast_shadows) else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		parent.add_child(mi)
		count += 1
	batches.clear()
	return count


## ---------------------------------------------------------------- Materialien
static var _tex_cache := {}


## Rauschtextur als feine Helligkeitsvariation (lo..1.0 statt schwarz..weiß)
static func _noise_tex(seed: int, freq: float, size := 256, lo := 0.86) -> NoiseTexture2D:
	var key := "n%d_%f_%f" % [seed, freq, lo]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var n := FastNoiseLite.new()
	n.seed = seed
	n.frequency = freq
	n.fractal_octaves = 3
	var t := NoiseTexture2D.new()
	t.width = size
	t.height = size
	t.seamless = true
	t.noise = n
	var ramp := Gradient.new()
	ramp.set_color(0, Color(lo, lo, lo))
	ramp.set_color(1, Color.WHITE)
	t.color_ramp = ramp
	_tex_cache[key] = t
	return t


## Fassadentexturen (Phase 10): 4 × 4 Rasterfelder je Kachel (1 Feld = 1 Geschoss × 1 Fensterachse), damit Fenster
## variieren: Vorhänge/Jalousien in der Farbe, je Fenster eigenes Licht bei Nacht (Emissionskarte), Glas glatt
## (Rauheitskarte), Fensterbank und Sturz als hellere Kanten. Liefert [Farbe, Rauheit, Emission].
const FACADE_TILE := 4


static func _facade_tex(style: String) -> Array:
	var key := "facade3_" + style
	if _tex_cache.has(key):
		return _tex_cache[key]
	var cell := 64
	var s := cell * FACADE_TILE
	var img := Image.create(s, s, false, Image.FORMAT_RGBA8)
	var rough := Image.create(s, s, false, Image.FORMAT_RGBA8)
	var emit := Image.create(s, s, false, Image.FORMAT_RGBA8)
	img.fill(Color(1, 1, 1))
	rough.fill(Color(0.85, 0.85, 0.85))
	emit.fill(Color.BLACK)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(style)
	var r := Rect2i(18, 18, 28, 30)  # Wohnhaus: kleines Fenster
	var glass := Color(0.2, 0.26, 0.32)
	match style:
		"buero":
			r = Rect2i(2, 12, 60, 40)
			glass = Color(0.22, 0.32, 0.42)
		"geschaeft":
			r = Rect2i(10, 14, 44, 36)
		"halle":
			r = Rect2i(0, 0, 0, 0)
	for gy in FACADE_TILE:
		for gx in FACADE_TILE:
			var o := Vector2i(gx * cell, gy * cell)
			if style == "halle":
				for x in range(0, cell, 8):
					img.fill_rect(Rect2i(o.x + x, o.y, 2, cell), Color(0.84, 0.84, 0.84))
					rough.fill_rect(Rect2i(o.x + x, o.y, 2, cell), Color(0.5, 0.5, 0.5))
				continue
			var w := Rect2i(o + r.position, r.size)
			var g := glass.lerp(Color(0.32, 0.36, 0.4), rng.randf() * 0.5)
			img.fill_rect(w.grow(2), Color(0.8, 0.8, 0.78))
			img.fill_rect(w, g)
			rough.fill_rect(w, Color(0.06, 0.06, 0.06))
			# Vorhang/Jalousie im oberen Teil (verschieden je Fenster)
			var curtain := int(rng.randf() * 0.5 * w.size.y)
			if curtain > 2:
				var cc: Color = [Color(0.85, 0.82, 0.74), Color(0.62, 0.66, 0.7), Color(0.75, 0.68, 0.58)][rng.randi() % 3]
				img.fill_rect(Rect2i(w.position, Vector2i(w.size.x, curtain)), cc)
				rough.fill_rect(Rect2i(w.position, Vector2i(w.size.x, curtain)), Color(0.9, 0.9, 0.9))
			# Fensterbank (hell) unter dem Fenster
			img.fill_rect(Rect2i(w.position.x - 3, w.end.y + 2, w.size.x + 6, 3), Color(0.92, 0.92, 0.9))
			if style != "buero":
				img.fill_rect(Rect2i(w.position.x + w.size.x / 2 - 1, w.position.y, 2, w.size.y), Color(0.8, 0.8, 0.78))
			# nachts: etwa 55 % der Fenster beleuchtet, warmes bis kühles Licht
			if rng.randf() < 0.55:
				var lc := Color("ffd9a0").lerp(Color("cfe3ff"), rng.randf() * 0.6) * (0.55 + rng.randf() * 0.45)
				emit.fill_rect(w, lc)
				if curtain > 2:
					emit.fill_rect(Rect2i(w.position, Vector2i(w.size.x, curtain)), lc * 0.55)
	var out := []
	for im in [img, rough, emit]:
		im.generate_mipmaps()
		out.append(ImageTexture.create_from_image(im))
	_tex_cache[key] = out
	return out


static func _triplanar(mat: StandardMaterial3D, scale: float) -> void:
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_scale = Vector3.ONE / scale


## Oberflächenstruktur (Phase 10): Normalkarte aus Rauschen; Stärke je Material
static func _normal_tex(seed: int, freq: float, strength: float) -> NoiseTexture2D:
	var key := "nm%d_%f_%f" % [seed, freq, strength]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var n := FastNoiseLite.new()
	n.seed = seed
	n.frequency = freq
	n.fractal_octaves = 4
	var t := NoiseTexture2D.new()
	t.width = 256
	t.height = 256
	t.seamless = true
	t.as_normal_map = true
	t.bump_strength = strength
	t.noise = n
	_tex_cache[key] = t
	return t


## Rauheitsvariation (Flecken, Abnutzung): Werte lo..hi
static func _rough_tex(seed: int, freq: float, lo: float, hi: float) -> NoiseTexture2D:
	var key := "rg%d_%f_%f_%f" % [seed, freq, lo, hi]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var t := _noise_tex(seed, freq, 256, 0.0).duplicate() as NoiseTexture2D
	var ramp := Gradient.new()
	ramp.set_color(0, Color(lo, lo, lo))
	ramp.set_color(1, Color(hi, hi, hi))
	t.color_ramp = ramp
	_tex_cache[key] = t
	return t


static func _detail(m: StandardMaterial3D, seed: int, freq: float, strength: float, rlo := -1.0, rhi := -1.0) -> void:
	m.normal_enabled = use_normal_maps
	m.normal_texture = _normal_tex(seed, freq, strength)
	m.normal_scale = 1.0
	if rlo >= 0.0:
		m.roughness_texture = _rough_tex(seed + 100, freq * 0.5, rlo, rhi)
		m.roughness = 1.0


## Grafikeinstellung „Texturen“: Oberflächenstruktur an/aus (auch für schon erzeugte Materialien)
static var use_normal_maps := true


func set_normal_maps(on: bool) -> void:
	use_normal_maps = on
	for m in materials.values():
		if m is StandardMaterial3D and (m as StandardMaterial3D).normal_texture != null:
			(m as StandardMaterial3D).normal_enabled = on


func material(key: String) -> Material:
	if materials.has(key):
		return materials[key]
	var m := make_material(key)
	materials[key] = m
	return m


const FACADE_COLORS := [
	Color("e9e2d4"), Color("d9c7a8"), Color("c9d2d6"), Color("e4d0c4"),
	Color("bfc6b8"), Color("efe9df"), Color("d6b9a0"), Color("a9b4be"),
]


static func make_material(key: String) -> Material:
	var m := StandardMaterial3D.new()
	m.roughness = 0.85
	var parts := key.split(":")
	# G2: fotobasierte PBR-Materialien aus der Materialbibliothek (CC0); sonst prozedurale Texturen wie bisher
	var surface := key if parts[0] == "floor" else parts[0]
	var tint := Color(0, 0, 0, 0)
	if parts[0] == "furn_fabric" and parts.size() > 1:
		tint = Color(parts[1]).lightened(0.25)
	if MaterialLibrary.apply(m, surface, tint):
		if parts[0] == "roof_tile":
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		return m
	match parts[0]:
		"wall":
			m.albedo_texture = _noise_tex(11, 0.2)
			_triplanar(m, 2.0)
			m.albedo_color = Color("e6e1d8")
			_detail(m, 111, 0.9, 1.6)
		"wall_server":
			m.albedo_color = Color("c3c9d1")
			_triplanar(m, 2.0)
			_detail(m, 112, 0.7, 1.2)
		"ceiling":
			m.albedo_color = Color("eeede9")
			m.roughness = 0.95
			_triplanar(m, 0.6)
			_detail(m, 113, 2.4, 0.8)
		"facade_company":
			m.albedo_color = Color("d9dde2")
			m.albedo_texture = _noise_tex(12, 0.15)
			_triplanar(m, 3.0)
			_detail(m, 114, 0.6, 2.2, 0.7, 0.92)
		"trim":
			m.albedo_color = Color("2b3442")
			m.roughness = 0.42
			m.metallic = 0.35
		"trim_light":
			m.albedo_color = Color("d6d3cb")
			m.roughness = 0.75
		"glass":
			m.albedo_color = Color(0.55, 0.7, 0.8, 0.24)
			m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			m.roughness = 0.03
			m.metallic = 0.4
			m.metallic_specular = 0.9
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		"roof":
			m.albedo_color = Color("474c54")
			m.albedo_texture = _noise_tex(13, 0.4)
			_triplanar(m, 4.0)
			_detail(m, 115, 1.2, 1.5, 0.75, 0.98)
		"roof_tile":
			m.albedo_color = Color("93432f")
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
			_triplanar(m, 0.45)
			_detail(m, 116, 3.0, 3.0, 0.55, 0.85)
		"floor":
			var kinds := {"wood": Color("a5784f"), "carpet": Color("5a636e"), "carpetBlue": Color("3d5677"), "epoxy": Color("8a9199"), "raised": Color("b5bbc3")}
			m.albedo_color = kinds.get(parts[1], Color("777777"))
			m.albedo_texture = _noise_tex(14, 0.6)
			_triplanar(m, 1.5)
			if parts[1] in ["wood", "epoxy", "raised"]:
				_detail(m, 117, 1.4, 0.8, 0.28, 0.6)
			else:
				m.roughness = 0.97
				_detail(m, 118, 6.0, 1.2)
		"ground":
			m.albedo_color = Color("67874a")
			m.albedo_texture = _noise_tex(21, 0.05, 512, 0.72)
			_triplanar(m, 12.0)
			_detail(m, 121, 0.35, 2.5)
		"road":
			m.albedo_color = Color("46494e")
			m.albedo_texture = _noise_tex(22, 0.5, 256, 0.78)
			_triplanar(m, 3.0)
			_detail(m, 122, 3.0, 1.4, 0.72, 0.96)
		"walk":
			m.albedo_color = Color("a3a19a")
			m.albedo_texture = _noise_tex(23, 0.9)
			_triplanar(m, 1.5)
			_detail(m, 123, 1.6, 1.8, 0.7, 0.95)
		"curb":
			m.albedo_color = Color("c4c2bb")
			_triplanar(m, 1.0)
			_detail(m, 124, 2.0, 1.0)
		"paving":
			m.albedo_color = Color("ada493")
			m.albedo_texture = _noise_tex(24, 1.2)
			_triplanar(m, 1.0)
			_detail(m, 125, 2.4, 2.6, 0.6, 0.92)
		"gravel":
			m.albedo_color = Color("bba989")
			m.albedo_texture = _noise_tex(25, 1.5)
			_triplanar(m, 1.0)
			_detail(m, 126, 6.0, 3.0)
		"mark":
			m.albedo_color = Color("ecece6")
			m.roughness = 0.55
		"hedge":
			m.albedo_color = Color("3c6631")
			m.albedo_texture = _noise_tex(26, 1.0, 256, 0.55)
			_triplanar(m, 1.0)
			_detail(m, 127, 2.5, 4.0)
		"fac":
			# fac:<stil>:<farbe> – Fassaden der Stadtgebäude (4 × 4 Fenster je Kachel, nachts teils beleuchtet)
			var tx := _facade_tex(parts[1])
			m.albedo_texture = tx[0]
			m.roughness_texture = tx[1]
			m.roughness = 1.0
			m.metallic = 0.08
			m.albedo_color = FACADE_COLORS[int(parts[2]) % FACADE_COLORS.size()] if parts[1] != "buero" else FACADE_COLORS[int(parts[2]) % 8].lerp(Color("b8c4cf"), 0.6)
			m.uv1_triplanar = true
			m.uv1_world_triplanar = true
			var cells := float(FACADE_TILE)
			m.uv1_scale = Vector3(1.0 / (3.0 * cells), 1.0 / (3.0 * cells), 1.0 / (3.0 * cells)) if parts[1] != "halle" else Vector3(1.0 / (4.0 * cells), 1.0 / (8.0 * cells), 1.0 / (4.0 * cells))
			if parts[1] != "halle":
				m.emission_enabled = true
				m.emission_texture = tx[2]
				m.emission = Color.WHITE
				# Multiplizieren: nur die Fensterflächen der Emissionskarte leuchten (Standard „Addieren“ ließe die Wand glühen)
				m.emission_operator = BaseMaterial3D.EMISSION_OP_MULTIPLY
				m.emission_energy_multiplier = 0.0
		"streetlamp":
			m.albedo_color = Color("fff3d6")
			m.emission_enabled = true
			m.emission = Color("ffd59a")
			m.emission_energy_multiplier = 0.2
		"furn_wood":
			m.albedo_color = Color("c9a57a")
			_triplanar(m, 0.8)
			m.albedo_texture = _noise_tex(31, 2.5, 256, 0.82)
			_detail(m, 131, 2.0, 0.6, 0.35, 0.55)
		"furn_white":
			m.albedo_color = Color("e7e8e6")
			m.roughness = 0.45
		"furn_dark":
			m.albedo_color = Color("2a2e34")
			m.roughness = 0.5
			m.metallic = 0.3
		"furn_fabric":
			m.albedo_color = Color(parts[1]) if parts.size() > 1 else Color("3f4c5f")
			m.roughness = 1.0
			_triplanar(m, 0.3)
			_detail(m, 132, 8.0, 1.0)
		"furn_metal":
			m.albedo_color = Color("9aa3ad")
			m.roughness = 0.32
			m.metallic = 0.85
		"screen":
			m.albedo_color = Color("0f2742")
			m.roughness = 0.08
			m.metallic = 0.2
			m.emission_enabled = true
			m.emission = Color("3d7fd6")
			m.emission_energy_multiplier = 0.9
		"screen_off":
			m.albedo_color = Color("0b0d10")
			m.roughness = 0.05
		"led_green":
			m.albedo_color = Color("30ff6a")
			m.emission_enabled = true
			m.emission = Color("30ff6a")
			m.emission_energy_multiplier = 3.0
		"plant":
			m.albedo_color = Color("3f7a3a")
			m.roughness = 0.8
		"pot":
			m.albedo_color = Color("eceae4")
			m.roughness = 0.6
		"carton":
			m.albedo_color = Color("a77b4f")
			m.roughness = 0.95
		"roof_unit":
			m.albedo_color = Color("9da3aa")
			m.roughness = 0.4
			m.metallic = 0.6
		"door_leaf":
			m.albedo_color = Color("b98a5c")
			m.albedo_texture = _noise_tex(28, 3.0, 256, 0.85)
			_triplanar(m, 0.6)
			m.roughness = 0.55
		"glass_door":
			m.albedo_color = Color(0.6, 0.75, 0.85, 0.32)
			m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			m.roughness = 0.05
			m.metallic = 0.3
		"door_locked":
			m.albedo_color = Color("7b8794")
			m.roughness = 0.4
		"metal":
			m.albedo_color = Color("5b6168")
			m.metallic = 0.6
			m.roughness = 0.4
		"lamp":
			m.albedo_color = Color("fff3d6")
			m.emission_enabled = true
			m.emission = Color("ffe2a8")
			m.emission_energy_multiplier = 2.0
		"trunk":
			m.albedo_color = Color("5a4331")
		"mulch":
			m.albedo_color = Color("4a3a2c")
			m.albedo_texture = _noise_tex(29, 6.0, 256, 0.6)
			_triplanar(m, 1.0)
		"planter":
			m.albedo_color = Color("c4bfb5")
		"gutter":
			m.albedo_color = Color("8d8b86")
		"pot_dark":
			m.albedo_color = Color("4f5358")
		"leaf":
			m.albedo_color = Color("4a7a3a")
			m.albedo_texture = _noise_tex(27, 2.0, 256, 0.55)
			_triplanar(m, 1.2)
			_detail(m, 128, 3.0, 5.0)
		"sign":
			m.albedo_color = Color("1f5fa8")
			m.roughness = 0.4
		_:
			m.albedo_color = Color.MAGENTA
	return m
