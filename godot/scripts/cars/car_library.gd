class_name CarLibrary
extends RefCounted
## Fahrzeugmodelle (G7, GRAPHICS_UPGRADE.md Abschnitt 27) aus dem Fahrzeuggenerator des Hauptspiels
## (src/world/cars/carShape.ts → core/exportCars.ts → godot/assets/models/cars.bin + godot/data/cars.json).
## 10 Klassen, je Detailstufe 0 (alle Teile inkl. Innenraum, Kennzeichen, Blinker) und Fernmodell (Stufe 1 + grobe
## Räder in einem Mesh mit Vertexfarben, Lichter getrennt); Räder mit Einheitsradius (Achse lokal X).
## Front = lokal +Z, Fahrerseite links (+X), Boden y = 0 – wie im Hauptspiel.

const INDEX_FILE := "res://data/cars.json"
const BIN_FILE := "res://assets/models/cars.bin"
const CLASSES := ["kleinwagen", "limousine", "kombi", "suv", "sport", "luxus", "transporter", "kastenwagen", "hochdach", "pickup"]
## Teile der Nahstufe → Materialgruppe (wie groupedParts() im Hauptspiel; Blinker getrennt für eigene Farben)
const GROUP := {"paint": "paint", "glass": "glass", "chrome": "chrome", "head": "head", "display": "head", "tail": "tail", "indL": "indL", "indR": "indR", "plate": "plate", "dark": "dark", "trim": "dark", "interior": "dark"}
## Lackfarben wie PAINTS im Hauptspiel (Farbe, Gewicht)
const PAINTS := [
	[Color("f2f2f0"), 14], [Color("1c1d20"), 12], [Color("8e9399"), 10], [Color("c9ccd0"), 9], [Color("2a3f66"), 6],
	[Color("6e1c1c"), 5], [Color("3d4248"), 6], [Color("b8a67f"), 4], [Color("2e4a34"), 3], [Color("d6d1c4"), 3], [Color("c4561e"), 2],
]
## Fernmodell: Vertexfarbe je Teil (Lack weiß → Instanzfarbe)
const FAR_TINT := {"paint": Color(1, 1, 1), "glass": Color(0.12, 0.15, 0.18), "trim": Color(0.1, 0.1, 0.1), "dark": Color(0.08, 0.08, 0.09), "chrome": Color(0.8, 0.8, 0.8), "plate": Color(0.9, 0.9, 0.9)}

static var _shared: CarLibrary

var index: Dictionary = {}
var _bin := PackedByteArray()
var mats := {}
var _near := {}      ## Klasse → {Gruppe: ArrayMesh}
var _far := {}       ## Klasse → {body: ArrayMesh, lights: ArrayMesh}
var _wheels := {}    ## "lod|tire|rim" → ArrayMesh
var ok := false


static func shared() -> CarLibrary:
	if _shared == null:
		_shared = CarLibrary.new()
		_shared._load()
	return _shared


func _load() -> void:
	var f := FileAccess.open(INDEX_FILE, FileAccess.READ)
	var b := FileAccess.open(BIN_FILE, FileAccess.READ)
	if f == null or b == null:
		push_warning("Fahrzeugmodelle fehlen (npm run world:export) – einfache Ersatzformen")
		return
	var d: Variant = JSON.parse_string(f.get_as_text())
	if not d is Dictionary:
		return
	index = d
	_bin = b.get_buffer(b.get_length())
	ok = _bin.size() == int(index.get("bytes", -1))
	if not ok:
		push_warning("cars.bin passt nicht zu cars.json (npm run world:export)")
	_materials()


func spec(cls: String) -> Dictionary:
	return index.get("classes", {}).get(cls, {}).get("spec", {})


func wheels_of(cls: String) -> Array:
	return index.get("classes", {}).get(cls, {}).get("wheels", [])


## ---------------------------------------------------------------- Rohdaten → Arrays
func _floats(a: Variant) -> PackedFloat32Array:
	if a == null:
		return PackedFloat32Array()
	var off := int(a.offset)
	return _bin.slice(off, off + int(a.count) * 4).to_float32_array()


func _vec3(fl: PackedFloat32Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	out.resize(fl.size() / 3)
	for i in out.size():
		out[i] = Vector3(fl[i * 3], fl[i * 3 + 1], fl[i * 3 + 2])
	return out


func _geo(e: Dictionary, tint := Color(0, 0, 0, 0)) -> Dictionary:
	var pos := _vec3(_floats(e.position))
	var nrm := _vec3(_floats(e.normal))
	var uvf := _floats(e.get("uv"))
	var uv := PackedVector2Array()
	if not uvf.is_empty():
		uv.resize(uvf.size() / 2)
		for i in uv.size():
			uv[i] = Vector2(uvf[i * 2], uvf[i * 2 + 1])
	var col := PackedColorArray()
	var cf := _floats(e.get("color"))
	if tint.a > 0.0:
		col.resize(pos.size())
		col.fill(tint)
	elif not cf.is_empty():
		col.resize(cf.size() / 3)
		for i in col.size():
			col[i] = Color(cf[i * 3], cf[i * 3 + 1], cf[i * 3 + 2])
	return {"v": pos, "n": nrm, "uv": uv, "c": col}


## Three.js: Dreiecke gegen den Uhrzeigersinn = Vorderseite; Godot: im Uhrzeigersinn → Reihenfolge umdrehen
static func _flip(g: Dictionary) -> void:
	var v: PackedVector3Array = g.v
	var n: PackedVector3Array = g.n
	var uv: PackedVector2Array = g.uv
	var c: PackedColorArray = g.c
	for i in range(0, v.size() - 2, 3):
		var t := v[i + 1]
		v[i + 1] = v[i + 2]
		v[i + 2] = t
		var tn := n[i + 1]
		n[i + 1] = n[i + 2]
		n[i + 2] = tn
		if not uv.is_empty():
			var tu := uv[i + 1]
			uv[i + 1] = uv[i + 2]
			uv[i + 2] = tu
		if not c.is_empty():
			var tc := c[i + 1]
			c[i + 1] = c[i + 2]
			c[i + 2] = tc
	g.v = v
	g.n = n
	g.uv = uv
	g.c = c


static func _append(dst: Dictionary, g: Dictionary, xf := Transform3D.IDENTITY) -> void:
	var v: PackedVector3Array = g.v
	var n: PackedVector3Array = g.n
	if xf != Transform3D.IDENTITY:
		var bn := xf.basis.inverse().transposed()
		for i in v.size():
			v[i] = xf * v[i]
			n[i] = (bn * n[i]).normalized()
	# Packed-Arrays sind Werte (Kopie beim Schreiben): erst holen, anhängen, zurückschreiben
	var dv: PackedVector3Array = dst.v
	dv.append_array(v)
	dst.v = dv
	var dn: PackedVector3Array = dst.n
	dn.append_array(n)
	dst.n = dn
	var uv: PackedVector2Array = g.uv
	if uv.is_empty():
		uv.resize(v.size())
	var duv: PackedVector2Array = dst.uv
	duv.append_array(uv)
	dst.uv = duv
	var c: PackedColorArray = g.c
	if c.is_empty():
		c.resize(v.size())
		c.fill(Color.WHITE)
	var dc: PackedColorArray = dst.c
	dc.append_array(c)
	dst.c = dc


static func _mesh(g: Dictionary, mat: Material) -> ArrayMesh:
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = g.v
	arr[Mesh.ARRAY_NORMAL] = g.n
	if not (g.uv as PackedVector2Array).is_empty():
		arr[Mesh.ARRAY_TEX_UV] = g.uv
	if not (g.c as PackedColorArray).is_empty():
		arr[Mesh.ARRAY_COLOR] = g.c
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	m.surface_set_material(0, mat)
	return m


static func _empty() -> Dictionary:
	return {"v": PackedVector3Array(), "n": PackedVector3Array(), "uv": PackedVector2Array(), "c": PackedColorArray()}


## ---------------------------------------------------------------- Meshes
## Nahstufe: Gruppe → ArrayMesh (paint, glass, chrome, head, tail, indL, indR, plate, dark)
func near_meshes(cls: String) -> Dictionary:
	if _near.has(cls):
		return _near[cls]
	var groups := {}
	var parts: Dictionary = index.get("classes", {}).get(cls, {}).get("lod0", {})
	for p: String in parts.keys():
		var gk: String = GROUP.get(p, "dark")
		if not groups.has(gk):
			groups[gk] = _empty()
		var g := _geo(parts[p])
		_flip(g)
		_append(groups[gk], g)
	var out := {}
	for gk: String in groups.keys():
		out[gk] = _mesh(groups[gk], mats[gk])
	_near[cls] = out
	return out


## Fernmodell: Stufe 1 + grobe Räder, Vertexfarben (body), Lichter (lights)
func far_meshes(cls: String) -> Dictionary:
	if _far.has(cls):
		return _far[cls]
	var body := _empty()
	var lights := _empty()
	var parts: Dictionary = index.get("classes", {}).get(cls, {}).get("lod1", {})
	for p: String in parts.keys():
		var is_light: bool = p == "head" or p == "tail"
		var t: Color = (Color(1, 0.97, 0.9) if p == "head" else Color(0.7, 0.05, 0.04)) if is_light else FAR_TINT.get(p, Color(0.1, 0.1, 0.1))
		var g := _geo(parts[p], t)
		_flip(g)
		_append(lights if is_light else body, g)
	var r := float(spec(cls).get("wheelR", 0.33))
	var we: Dictionary = index.get("wheels", {}).get("lod1", {}).get("tire", {})
	for wh in wheels_of(cls):
		var g := _geo(we, Color(0.06, 0.06, 0.06))
		_flip(g)
		_append(body, g, Transform3D(Basis().scaled(Vector3(r, r, r)), Vector3(wh.x, wh.y, wh.z)))
	var out := {"body": _mesh(body, mats.far), "lights": _mesh(lights, mats.far_lights)}
	_far[cls] = out
	return out


## Stufe 2 (Ferne): einfacher Stellvertreter aus den Maßen der Klasse – Karosserie, Kabine, Räder (~60 Dreiecke),
## Vertexfarben wie das Fernmodell (Lack weiß → Instanzfarbe)
func proxy_mesh(cls: String) -> ArrayMesh:
	var key := "proxy|" + cls
	if _wheels.has(key):
		return _wheels[key]
	var sp := spec(cls)
	var l := float(sp.get("l", 4.5))
	var w := float(sp.get("w", 1.8))
	var h := float(sp.get("h", 1.5))
	var sill := float(sp.get("sill", 0.17))
	var belt := float(sp.get("belt", 0.95))
	var ws := float(sp.get("ws", 1.2))
	var roof_end := float(sp.get("roofEnd", 0.3))
	var m := CityMesh.new()
	var paint := Color.WHITE
	var glass := Color(0.12, 0.15, 0.18)
	m.box(-w / 2.0, sill, -l / 2.0 + 0.05, w / 2.0, belt, l / 2.0 - 0.05, paint)
	m.box(-w / 2.0 + 0.1, belt, -l / 2.0 + roof_end, w / 2.0 - 0.1, h - 0.06, l / 2.0 - ws, glass)
	m.box(-w / 2.0 + 0.14, h - 0.06, -l / 2.0 + roof_end + 0.05, w / 2.0 - 0.14, h, l / 2.0 - ws - 0.1, paint)
	var r := float(sp.get("wheelR", 0.33))
	for e in wheels_of(cls):
		var x := float(e.x)
		var z := float(e.z)
		m.box(x - 0.12 * signf(x) - 0.1, 0.0, z - r, x - 0.12 * signf(x) + 0.1, r * 2.0, z + r, Color(0.06, 0.06, 0.06))
	var mesh := VegMesh.build([[m, mats.far]])
	_wheels[key] = mesh
	return mesh


## Rad (Einheitsradius): part = tire | rim
func wheel_mesh(lod: int, part: String) -> ArrayMesh:
	var key := "%d|%s" % [lod, part]
	if _wheels.has(key):
		return _wheels[key]
	var g := _geo(index.get("wheels", {}).get("lod%d" % lod, {}).get(part, {}))
	_flip(g)
	var m := _mesh(g, mats.tire if part == "tire" else mats.rim)
	_wheels[key] = m
	return m


## ---------------------------------------------------------------- Materialien (geteilt)
func _materials() -> void:
	var paint := StandardMaterial3D.new()
	paint.vertex_color_use_as_albedo = true   # Instanzfarbe (MultiMesh) bzw. Lackfarbe
	paint.metallic = 0.55
	paint.roughness = 0.32
	paint.clearcoat_enabled = true
	paint.clearcoat = 1.0
	paint.clearcoat_roughness = 0.06
	mats.paint = paint
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.082, 0.125, 0.165, 0.82)
	glass.metallic = 0.25
	glass.roughness = 0.03
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.cull_mode = BaseMaterial3D.CULL_DISABLED
	mats.glass = glass
	mats.dark = _std(Color("16181b"), 0.7, 0.1)
	mats.chrome = _std(Color("e6e9ec"), 0.12, 1.0)
	var head := _std(Color("f2f4f7"), 0.08, 0.3)
	head.emission_enabled = true
	head.emission = Color("fff4dc")
	head.emission_energy_multiplier = 0.15
	mats.head = head
	for k in ["tail", "indL", "indR", "far_lights"]:
		var m := StandardMaterial3D.new()
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.vertex_color_use_as_albedo = true
		mats[k] = m
	var plate := _std(Color.WHITE, 0.4, 0.0)
	plate.albedo_texture = _plate_texture()
	mats.plate = plate
	var tire := _std(Color.WHITE, 0.92, 0.0)
	tire.albedo_texture = _tread_texture()
	tire.uv1_scale = Vector3(1, 6, 1)
	mats.tire = tire
	var rim := _std(Color("c5c9ce"), 0.28, 0.9)
	rim.vertex_color_use_as_albedo = true
	mats.rim = rim
	var far := _std(Color.WHITE, 0.4, 0.4)
	far.vertex_color_use_as_albedo = true
	mats.far = far


func _std(c: Color, rough: float, metal: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	return m


## Reifenprofil wie im Hauptspiel: Profilblöcke über die Lauffläche, glatte Flanken
func _tread_texture() -> Texture2D:
	var img := Image.create(64, 256, false, Image.FORMAT_RGB8)
	img.fill(Color("1b1c1e"))
	for y in range(0, 256, 8):
		img.fill_rect(Rect2i(16, y, 5, 5), Color("0d0e0f"))
		img.fill_rect(Rect2i(27, y + 3, 4, 4), Color("0d0e0f"))
		img.fill_rect(Rect2i(35, y, 4, 4), Color("0d0e0f"))
		img.fill_rect(Rect2i(43, y + 3, 5, 5), Color("0d0e0f"))
	img.fill_rect(Rect2i(0, 0, 8, 256), Color("26282b"))
	img.fill_rect(Rect2i(56, 0, 8, 256), Color("26282b"))
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


## Kennzeichen: weiß, blaues Euro-Feld, schwarzer Rand, angedeutete Zeichen (Text nur bei Firmenwagen als Label3D)
func _plate_texture() -> Texture2D:
	var img := Image.create(256, 56, false, Image.FORMAT_RGB8)
	img.fill(Color("f2f2ee"))
	img.fill_rect(Rect2i(0, 0, 26, 56), Color("1f4fa8"))
	for x in [0, 255]:
		img.fill_rect(Rect2i(x, 0, 1, 56), Color("222222"))
	img.fill_rect(Rect2i(0, 0, 256, 2), Color("222222"))
	img.fill_rect(Rect2i(0, 54, 256, 2), Color("222222"))
	var rng := RandomNumberGenerator.new()
	rng.seed = 2026
	var x := 40
	for k in 8:
		if k == 2 or k == 5:
			x += 12
			continue
		img.fill_rect(Rect2i(x, 13, 17, 30), Color("151515"))
		img.fill_rect(Rect2i(x + 4, 18, 9, 20), Color("f2f2ee"))
		x += 24
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


## Lackfarbe nach Gewichten (Zufall)
static func pick_paint(rng: RandomNumberGenerator) -> Color:
	var total := 0
	for p in PAINTS:
		total += int(p[1])
	var r := rng.randi() % total
	for p in PAINTS:
		r -= int(p[1])
		if r < 0:
			return p[0]
	return PAINTS[0][0]


## Klasse für den Verkehr wie trafficClass() im Hauptspiel (ohne Lieferwagen-Häufung)
static func traffic_class(rng: RandomNumberGenerator) -> String:
	var table := [["kleinwagen", 0.2], ["limousine", 0.18], ["kombi", 0.16], ["suv", 0.16], ["hochdach", 0.07], ["transporter", 0.07], ["luxus", 0.06], ["sport", 0.04], ["pickup", 0.03], ["kastenwagen", 0.03]]
	var r := rng.randf()
	var acc := 0.0
	for e in table:
		acc += float(e[1])
		if r < acc:
			return e[0]
	return "limousine"


## Nacht: Scheinwerfer heller (Rückleuchten über die Instanzfarben)
func set_night(n: float) -> void:
	if mats.has("head"):
		(mats.head as StandardMaterial3D).emission_energy_multiplier = 0.15 + n * 4.5
