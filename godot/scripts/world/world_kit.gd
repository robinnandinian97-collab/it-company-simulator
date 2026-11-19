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
		var flat_key: bool = key.begins_with("ground") or key.begins_with("road") or key.begins_with("mark") or key.begins_with("walk") or key.begins_with("floor") or key in ["glass", "paving", "gravel", "lamp", "ceiling"]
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


## Fassadentextur: ein Rasterfeld = 1 Geschoss × 1 Fensterachse (Wand, Fenster, Sturz)
static func _facade_tex(style: String) -> ImageTexture:
	var key := "facade_" + style
	if _tex_cache.has(key):
		return _tex_cache[key]
	var s := 64
	var img := Image.create(s, s, false, Image.FORMAT_RGBA8)
	var wall := Color(1, 1, 1)
	var glass := Color(0.22, 0.29, 0.36)
	var frame := Color(0.82, 0.82, 0.8)
	img.fill(wall)
	var r := Rect2i(18, 18, 28, 30)  # Wohnhaus: kleines Fenster
	match style:
		"buero":
			r = Rect2i(2, 12, 60, 40)
			glass = Color(0.25, 0.36, 0.46)
		"geschaeft":
			r = Rect2i(10, 14, 44, 36)
		"halle":
			r = Rect2i(0, 0, 0, 0)
	if r.size.x > 0:
		img.fill_rect(r.grow(2), frame)
		img.fill_rect(r, glass)
		if style != "buero":
			img.fill_rect(Rect2i(r.position.x + r.size.x / 2 - 1, r.position.y, 2, r.size.y), frame)
	if style == "halle":
		for x in range(0, s, 8):
			img.fill_rect(Rect2i(x, 0, 2, s), Color(0.86, 0.86, 0.86))
	img.generate_mipmaps()
	var t := ImageTexture.create_from_image(img)
	_tex_cache[key] = t
	return t


static func _triplanar(mat: StandardMaterial3D, scale: float) -> void:
	mat.uv1_triplanar = true
	mat.uv1_world_triplanar = true
	mat.uv1_scale = Vector3.ONE / scale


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
	match parts[0]:
		"wall":
			m.albedo_color = Color("e8e4dc")
			m.albedo_texture = _noise_tex(11, 0.2)
			_triplanar(m, 2.0)
			m.albedo_color = Color("ebe7df")
		"wall_server":
			m.albedo_color = Color("c9ced6")
		"ceiling":
			m.albedo_color = Color("f2f1ee")
			m.roughness = 0.95
		"facade_company":
			m.albedo_color = Color("dfe3e8")
			m.albedo_texture = _noise_tex(12, 0.15)
			_triplanar(m, 3.0)
		"trim":
			m.albedo_color = Color("2b3442")
			m.roughness = 0.5
		"glass":
			m.albedo_color = Color(0.55, 0.7, 0.8, 0.28)
			m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			m.roughness = 0.05
			m.metallic = 0.2
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		"roof":
			m.albedo_color = Color("4a4f57")
			m.albedo_texture = _noise_tex(13, 0.4)
			_triplanar(m, 4.0)
		"roof_tile":
			m.albedo_color = Color("9a4a36")
			m.cull_mode = BaseMaterial3D.CULL_DISABLED
		"floor":
			var kinds := {"wood": Color("a5784f"), "carpet": Color("5d6672"), "carpetBlue": Color("3f5878"), "epoxy": Color("8d949c"), "raised": Color("b8bec6")}
			m.albedo_color = kinds.get(parts[1], Color("777777"))
			m.albedo_texture = _noise_tex(14, 0.6)
			_triplanar(m, 1.5)
			m.roughness = 0.5 if parts[1] in ["wood", "epoxy"] else 0.95
		"ground":
			m.albedo_color = Color("6f8f4e")
			m.albedo_texture = _noise_tex(21, 0.05, 512, 0.78)
			_triplanar(m, 12.0)
		"road":
			m.albedo_color = Color("4a4d52")
			m.albedo_texture = _noise_tex(22, 0.5, 256, 0.8)
			_triplanar(m, 3.0)
			m.roughness = 0.92
		"walk":
			m.albedo_color = Color("a7a59e")
			m.albedo_texture = _noise_tex(23, 0.9)
			_triplanar(m, 1.5)
		"curb":
			m.albedo_color = Color("c4c2bb")
		"paving":
			m.albedo_color = Color("b2a99a")
			m.albedo_texture = _noise_tex(24, 1.2)
			_triplanar(m, 1.0)
		"gravel":
			m.albedo_color = Color("bfae8d")
			m.albedo_texture = _noise_tex(25, 1.5)
			_triplanar(m, 1.0)
		"mark":
			m.albedo_color = Color("eeeeea")
			m.roughness = 0.6
		"hedge":
			m.albedo_color = Color("3f6b34")
			m.albedo_texture = _noise_tex(26, 1.0, 256, 0.6)
			_triplanar(m, 1.0)
		"fac":
			# fac:<stil>:<farbe> – Fassaden der Stadtgebäude
			m.albedo_texture = _facade_tex(parts[1])
			m.albedo_color = FACADE_COLORS[int(parts[2]) % FACADE_COLORS.size()] if parts[1] != "buero" else FACADE_COLORS[int(parts[2]) % 8].lerp(Color("b8c4cf"), 0.6)
			m.uv1_triplanar = true
			m.uv1_world_triplanar = true
			m.uv1_scale = Vector3(1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0) if parts[1] != "halle" else Vector3(1.0 / 4.0, 1.0 / 8.0, 1.0 / 4.0)
			m.roughness = 0.7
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
		"leaf":
			m.albedo_color = Color("4c7a3c")
			m.albedo_texture = _noise_tex(27, 2.0, 256, 0.6)
			_triplanar(m, 1.2)
		"sign":
			m.albedo_color = Color("1f5fa8")
			m.roughness = 0.4
		_:
			m.albedo_color = Color.MAGENTA
	return m
