class_name Streetscape
extends Node3D
## Straßenraum der Godot-Welt (G6, GRAPHICS_UPGRADE.md Abschnitt 26) nach src/world/rooms/streetscape.ts:
##   Straßenmöbel (Bänke, Mülleimer, Fahrradständer mit Rädern, Briefkästen, Litfaßsäulen, Bushaltestellen,
##   Hydranten, Verkehrszeichen) als MultiMesh je Art und Kachel, mit Kollision aus den Daten · Rinnsteine ·
##   Schachtdeckel und Straßenabläufe · Parkplätze mit Markierung · Zufahrten · Hintergrundbebauung · Paketstation.
## Pflanzkübel stellt die Vegetation (G6a), geparkte Autos kommen mit G7.

const CELL := 256.0
const KINDS := ["bench", "bin", "bikeRack", "mailbox", "adColumn", "busStop", "hydrant", "trafficSign"]
## Kollisionshöhe je Art (Rechteck aus den Daten)
const HEIGHT := {"bench": 0.9, "bin": 1.0, "bikeRack": 0.9, "mailbox": 1.5, "adColumn": 3.0, "busStop": 2.5, "hydrant": 0.8, "trafficSign": 2.6}

var builder: WorldBuilder
var street: Dictionary
var mats := {}
var _meshes := {}            ## Variante → ArrayMesh
var _groups := {}            ## "variante|kachel" → [Transform3D]
var nodes: Array[GeometryInstance3D] = []
var labels: Array[Label3D] = []
var stats := {"furniture": 0, "signs": 0, "decals": 0, "lots": 0, "driveways": 0, "background": 0, "colliders": 0, "multimeshes": 0}


func build(b: WorldBuilder, street_data: Dictionary) -> void:
	name = "Strassenraum"
	builder = b
	street = street_data
	_materials()
	_furniture()
	_road_details()
	_gutters()
	_lots()
	_background()
	_parcel_station()
	_parked_colliders()
	_commit()


func _std(col: Color, rough: float, metal := 0.0, vcol := true) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.roughness = rough
	m.metallic = metal
	m.vertex_color_use_as_albedo = vcol
	return m


func _materials() -> void:
	mats.iron = _std(Color.WHITE, 0.45, 0.35)
	mats.paint = _std(Color.WHITE, 0.4, 0.2)
	var wood := StandardMaterial3D.new()
	if not MaterialLibrary.apply(wood, "furn_wood"):
		wood.albedo_color = Color("8a6542")
	wood.vertex_color_use_as_albedo = false
	mats.wood = wood
	var glass := _std(Color(0.85, 0.92, 0.95, 0.3), 0.05, 0.1, false)
	glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.cull_mode = BaseMaterial3D.CULL_DISABLED
	mats.glass = glass
	var poster := _std(Color.WHITE, 0.7, 0.0, false)
	poster.albedo_texture = CityTextures.posters()
	mats.poster = poster
	var signs := _std(Color.WHITE, 0.45, 0.0, false)
	signs.albedo_texture = CityTextures.signs()
	signs.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	signs.alpha_scissor_threshold = 0.5
	mats.signs = signs
	mats.concrete = builder.kit.material("curb")
	var decal := _std(Color.WHITE, 0.55, 0.4, false)
	decal.albedo_texture = CityTextures.decals()
	decal.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	decal.alpha_scissor_threshold = 0.4
	mats.decal = decal
	var screen := _std(Color.WHITE, 0.2, 0.0, true)
	screen.emission_enabled = true
	screen.emission = Color("7fd3ff")
	screen.emission_energy_multiplier = 0.9
	mats.screen = screen


## ---------------------------------------------------------------- Möbel (lokal: +Z Gehweg, −Z Fahrbahn wie im Hauptspiel)
func _mesh(variant: String) -> ArrayMesh:
	if _meshes.has(variant):
		return _meshes[variant]
	var s := {}
	var get_m := func(k: String) -> CityMesh:
		if not s.has(k):
			s[k] = CityMesh.new()
		return s[k]
	var kind := variant.get_slice(":", 0)
	var iron_c := Color("2f3a33")
	var grey := Color("5c6268")
	match kind:
		"bench":
			var iron: CityMesh = get_m.call("iron")
			var wood: CityMesh = get_m.call("wood")
			for lx in [-0.7, 0.7]:
				iron.obox(Vector3(lx, 0.22, 0.02), Vector3(0.07, 0.44, 0.46), Basis(), iron_c)
				iron.obox(Vector3(lx, 0.62, -0.2), Vector3(0.06, 0.42, 0.06), Basis(Vector3.RIGHT, -0.15), iron_c)
			for i in 4:
				wood.obox(Vector3(0, 0.45, 0.2 - i * 0.12), Vector3(1.75, 0.04, 0.09), Basis())
			for i in 2:
				wood.obox(Vector3(0, 0.62 + i * 0.16, -0.24 - i * 0.025), Vector3(1.75, 0.1, 0.035), Basis(Vector3.RIGHT, -0.15))
		"bin":
			var col := Color("d06a1e") if variant.ends_with("0") else Color("3f6b4a")
			var iron: CityMesh = get_m.call("iron")
			var paint: CityMesh = get_m.call("paint")
			iron.cyl(Vector3(0, 0, 0), Vector3(0, 1.0, 0), 0.04, 8, grey)
			paint.cyl(Vector3(0, 0.35, 0.05), Vector3(0, 0.9, 0.05), 0.2, 14, col)
			iron.cyl(Vector3(0, 0.885, 0.05), Vector3(0, 0.915, 0.05), 0.21, 14, grey)
			iron.cyl(Vector3(0, 0.6, 0.05), Vector3(0, 0.64, 0.05), 0.205, 14, Color("2a2c30"), false)
		"bikeRack":
			var iron: CityMesh = get_m.call("iron")
			for lx in [-0.9, 0.0, 0.9]:
				_hoop(iron, Vector3(lx, 0, 0), 0.38, 0.68, grey)
			var bikes := int(variant.get_slice(":", 1))
			var cols := [Color("2b5d8f"), Color("8f2b2b"), Color("2f6b3f"), Color("1d1f22"), Color("c9c9c4"), Color("d0882a")]
			for i in bikes:
				_bike(get_m.call("paint"), iron, Vector3(-0.9 + i * 0.9 + 0.12, 0, 0.05), cols[(i * 3 + bikes) % cols.size()])
		"mailbox":
			var iron: CityMesh = get_m.call("iron")
			var paint: CityMesh = get_m.call("paint")
			iron.obox(Vector3(0, 0.42, 0), Vector3(0.07, 0.84, 0.07), Basis(), grey)
			paint.obox(Vector3(0, 1.08, 0), Vector3(0.4, 0.5, 0.32), Basis(), Color("f2c20f"))
			paint.cyl(Vector3(-0.2, 1.33, 0), Vector3(0.2, 1.33, 0), 0.16, 12, Color("f2c20f"))
			iron.obox(Vector3(0, 1.18, 0.162), Vector3(0.24, 0.03, 0.01), Basis(), Color("1d1f22"))
		"adColumn":
			var poster: CityMesh = get_m.call("poster")
			var iron: CityMesh = get_m.call("iron")
			poster.tube(Vector3(0, 0.2, 0), Vector3(0, 2.7, 0), 0.52, 0.52, 18, 0.0, Color.WHITE, Color.WHITE)
			# Plakat-UV: einmal herum = ganzer Atlas (4 Motive), unten → oben
			for i in poster.uv.size():
				poster.uv[i] = Vector2(poster.uv[i].x / (TAU * 0.52), 1.0 - poster.uv[i].y / 2.5)
			iron.cyl(Vector3(0, 0, 0), Vector3(0, 0.2, 0), 0.56, 18, Color("2f4a3a"))
			iron.cyl(Vector3(0, 2.7, 0), Vector3(0, 2.86, 0), 0.6, 18, Color("2f4a3a"))
			iron.ellipsoid(Vector3(0, 2.9, 0), Vector3(0.45, 0.25, 0.45), Color("2f4a3a"))
		"busStop":
			var iron: CityMesh = get_m.call("iron")
			var steel := Color("6b7177")
			for lx in [-1.6, 1.6]:
				for lz in [-0.5, 0.5]:
					iron.obox(Vector3(lx, 1.2, lz), Vector3(0.07, 2.4, 0.07), Basis(), steel)
			iron.obox(Vector3(0, 2.45, 0), Vector3(3.4, 0.1, 1.3), Basis(), steel)
			var glass: CityMesh = get_m.call("glass")
			glass.obox(Vector3(0, 1.25, 0.5), Vector3(3.2, 1.9, 0.02), Basis())
			for lx in [-1.6, 1.6]:
				glass.obox(Vector3(lx, 1.25, 0), Vector3(0.02, 1.9, 0.95), Basis())
			var poster: CityMesh = get_m.call("poster")
			poster.quad4(Vector3(1.55, 0.4, 0.47), Vector3(0.45, 0.4, 0.47), Vector3(0.45, 2.0, 0.47), Vector3(1.55, 2.0, 0.47), Vector3.FORWARD, Color.WHITE, Rect2(0.25, 0, 0.25, 1))
			get_m.call("wood").obox(Vector3(-0.4, 0.46, 0.3), Vector3(1.8, 0.05, 0.36), Basis())
			for lx in [-1.1, 0.3]:
				iron.obox(Vector3(lx, 0.22, 0.3), Vector3(0.05, 0.44, 0.3), Basis(), steel)
		"hydrant":
			var paint: CityMesh = get_m.call("paint")
			var red := Color("c0262c")
			paint.cyl(Vector3(0, 0, 0), Vector3(0, 0.7, 0), 0.1, 12, red)
			paint.ellipsoid(Vector3(0, 0.72, 0), Vector3(0.11, 0.09, 0.11), red)
			paint.cyl(Vector3(-0.16, 0.45, 0), Vector3(0.16, 0.45, 0), 0.045, 8, Color("e8e8e2"))
		"trafficSign":
			var sk := variant.get_slice(":", 1)
			get_m.call("iron").cyl(Vector3(0, 0, 0), Vector3(0, 2.55, 0), 0.035, 6, grey)
			var signs: CityMesh = get_m.call("signs")
			var h := 0.31
			var f := CityTextures.sign_rect(sk)
			signs.quad4(Vector3(h, 2.25 - h, 0.045), Vector3(-h, 2.25 - h, 0.045), Vector3(-h, 2.25 + h, 0.045), Vector3(h, 2.25 + h, 0.045), Vector3.BACK, Color.WHITE, Rect2(f.position.x, f.end.y, f.size.x, -f.size.y))
			var bk := CityTextures.sign_rect(CityTextures.back_of(sk))
			signs.quad4(Vector3(-h, 2.25 - h, 0.035), Vector3(h, 2.25 - h, 0.035), Vector3(h, 2.25 + h, 0.035), Vector3(-h, 2.25 + h, 0.035), Vector3.FORWARD, Color.WHITE, Rect2(bk.position.x, bk.end.y, bk.size.x, -bk.size.y))
	var surfaces := []
	for k: String in s.keys():
		surfaces.append([s[k], mats[k]])
	var mesh := VegMesh.build(surfaces)
	_meshes[variant] = mesh
	return mesh


## Anlehnbügel: zwei Pfosten + Halbkreis oben
func _hoop(m: CityMesh, c: Vector3, r: float, h: float, col: Color) -> void:
	var prev := c + Vector3(-r, 0, 0)
	m.cyl(prev, c + Vector3(-r, h, 0), 0.022, 6, col, false)
	m.cyl(c + Vector3(r, 0, 0), c + Vector3(r, h, 0), 0.022, 6, col, false)
	prev = c + Vector3(-r, h, 0)
	for k in range(1, 9):
		var a := PI - PI * k / 8.0
		var p := c + Vector3(cos(a) * r, h + sin(a) * r * 0.6, 0)
		m.cyl(prev, p, 0.022, 6, col, false)
		prev = p


func _ring(m: CityMesh, c: Vector3, r: float, col: Color) -> void:
	var prev := c + Vector3(0, r, 0)
	for k in range(1, 15):
		var a := TAU * k / 14.0
		var p := c + Vector3(0, cos(a) * r, sin(a) * r)
		m.cyl(prev, p, 0.022, 4, col, false)
		prev = p


## Fahrrad entlang lokal Z (im Bügel stehend)
func _bike(paint: CityMesh, iron: CityMesh, o: Vector3, col: Color) -> void:
	var f := func(d: float, y: float) -> Vector3: return o + Vector3(0, y, d)
	for d in [-0.5, 0.5]:
		_ring(iron, f.call(d, 0.33), 0.3, Color("151618"))
	paint.cyl(f.call(-0.5, 0.33), f.call(0.0, 0.33), 0.018, 5, col, false)
	paint.cyl(f.call(0.0, 0.33), f.call(-0.18, 0.66), 0.018, 5, col, false)
	paint.cyl(f.call(-0.18, 0.66), f.call(0.3, 0.64), 0.018, 5, col, false)
	paint.cyl(f.call(0.0, 0.33), f.call(0.3, 0.64), 0.018, 5, col, false)
	paint.cyl(f.call(0.5, 0.33), f.call(0.38, 0.85), 0.015, 5, col, false)
	iron.cyl(f.call(-0.2, 0.68), f.call(-0.22, 0.84), 0.012, 4, Color("2a2c30"), false)
	iron.obox(f.call(-0.22, 0.86), Vector3(0.1, 0.04, 0.22), Basis(), Color("1a1b1d"))
	iron.obox(f.call(0.38, 0.86), Vector3(0.5, 0.03, 0.04), Basis(), Color("1a1b1d"))


func _furniture() -> void:
	for it in street.get("furniture", []):
		var kind := str(it.kind)
		if not kind in KINDS:
			continue
		var x: float = it.x
		var z: float = it.z
		var rng := RandomNumberGenerator.new()
		rng.seed = int(round(x * 97.0 + z * 31.0))
		var variant := kind
		match kind:
			"bin":
				variant = "bin:%d" % (rng.randi() % 2)
			"bikeRack":
				variant = "bikeRack:%d" % (1 + rng.randi() % 3)
			"trafficSign":
				variant = "trafficSign:" + str(it.get("sign", "speed50"))
				stats.signs += 1
				_sign_label(it)
		var key := "%s|%d|%d" % [variant, int(floor(x / CELL)), int(floor(z / CELL))]
		if not _groups.has(key):
			_groups[key] = []
		(_groups[key] as Array).append(Transform3D(Basis(Vector3.UP, float(it.rotY)), Vector3(x, 0, z)))
		var r: Dictionary = it.rect
		builder._collider(r.minX, 0.0, r.minZ, r.maxX, HEIGHT[kind], r.maxZ)
		stats.colliders += 1
		stats.furniture += 1


## Ziffern/Buchstaben der Verkehrszeichen (Tempo 30/50, Haltestelle „H“)
func _sign_label(it: Dictionary) -> void:
	var sk := str(it.get("sign", ""))
	var text: String = {"speed30": "30", "speed50": "50", "bus": "H"}.get(sk, "")
	if text == "":
		return
	var l := Label3D.new()
	l.text = text
	l.font_size = 120 if sk != "bus" else 150
	l.pixel_size = 0.0028
	l.modulate = Color("111111") if sk != "bus" else Color("2a8a3a")
	l.outline_size = 0
	l.double_sided = false
	l.shaded = true
	var b := Basis(Vector3.UP, float(it.rotY))
	l.position = Vector3(it.x, 2.26, it.z) + b * Vector3(0, 0, 0.05)
	l.rotation.y = float(it.rotY)
	l.visibility_range_end = 45.0
	add_child(l)
	labels.append(l)


## ---------------------------------------------------------------- Straße
func _road_details() -> void:
	var m := CityMesh.new()
	for d in street.get("roadDetails", []):
		var manhole := str(d.kind) == "manhole"
		var w := 0.75 if manhole else 0.62
		var h := 0.75 if manhole else 0.36
		var uv := Rect2(0.0, 0.0, 0.5, 1.0) if manhole else Rect2(0.53, 0.19, 0.44, 0.62)
		var b := Basis(Vector3.UP, float(d.rotY))
		var c := Vector3(d.x, 0.028, d.z)
		m.quad4(c + b * Vector3(-w / 2, 0, h / 2), c + b * Vector3(w / 2, 0, h / 2), c + b * Vector3(w / 2, 0, -h / 2), c + b * Vector3(-w / 2, 0, -h / 2), Vector3.UP, Color.WHITE, uv)
		stats.decals += 1
	if not m.is_empty():
		var mi := MeshInstance3D.new()
		mi.name = "Schachtdeckel"
		mi.mesh = VegMesh.build([[m, mats.decal]])
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)
		nodes.append(mi)


## Rinnsteine (Pflasterstreifen am Fahrbahnrand) entlang aller Straßenabschnitte
func _gutters() -> void:
	var city := builder.city
	var hw: float = float(city.roadWidth) / 2.0
	var nodes_by := {}
	for n in city.nodes:
		nodes_by[n.id] = n
	for e in city.edges:
		var a: Dictionary = nodes_by[e.a]
		var c: Dictionary = nodes_by[e.b]
		for side in [-1.0, 1.0]:
			if e.axis == "x":
				var z: float = float(a.z) + side * hw
				builder.kit.flat("gutter", float(a.x) + hw, minf(z, z - side * 0.32), float(c.x) - hw, maxf(z, z - side * 0.32), 0.022)
			else:
				var x: float = float(a.x) + side * hw
				builder.kit.flat("gutter", minf(x, x - side * 0.32), float(a.z) + hw, maxf(x, x - side * 0.32), float(c.z) - hw, 0.022)


func _lots() -> void:
	for lot in street.get("parkingLots", []):
		var r: Dictionary = lot.rect
		builder.kit.flat("road", r.minX, r.minZ, r.maxX, r.maxZ, 0.024)
		for l in lot.get("lines", []):
			builder.kit.flat("mark", l.minX, l.minZ, l.maxX, l.maxZ, 0.029)
		stats.lots += 1
	for d in street.get("driveways", []):
		builder.kit.flat("paving", d.minX, d.minZ, d.maxX, d.maxZ, 0.024)
		stats.driveways += 1


## Hintergrundbebauung jenseits der Stadtgrenze (nicht begehbar, ohne Kollision)
func _background() -> void:
	for bg in street.get("background", []):
		var r: Dictionary = bg.rect
		var style := str(bg.style)
		var key := "fac:%s:%d" % [style if style in ["buero", "halle", "geschaeft"] else "wohn", int(bg.color)]
		var h: float = bg.height
		builder.kit.box(key, r.minX, 0.0, r.minZ, r.maxX, h, r.maxZ)
		builder.kit.box("roof", r.minX - 0.1, h, r.minZ - 0.1, r.maxX + 0.1, h + 0.35, r.maxZ + 0.1)
		builder.kit.box("trim_light", r.minX - 0.15, h + 0.35, r.minZ - 0.15, r.maxX + 0.15, h + 0.6, r.maxZ + 0.15)
		stats.background += 1


## Paketstation „PaketBox 24/7“ (Erweiterung W2; Bedienung folgt mit G9)
func _parcel_station() -> void:
	var p: Dictionary = street.get("parcelStation", {})
	if p.is_empty():
		return
	var root := Node3D.new()
	root.name = "Paketstation"
	root.position = Vector3(p.x, 0, p.z)
	add_child(root)
	var dark := Color("15191f")
	var body := Color("1d5050")
	var door := Color("d9dde2")
	var m := CityMesh.new()
	var met := CityMesh.new()
	m.obox(Vector3(0, 0.06, 0), Vector3(4.3, 0.12, 0.95), Basis(), dark)
	m.obox(Vector3(0, 1.12, -0.05), Vector3(4.2, 2.0, 0.78), Basis(), body)
	m.obox(Vector3(0, 2.2, 0.12), Vector3(4.5, 0.08, 1.25), Basis(), dark)
	m.obox(Vector3(0, 2.16, 0.74), Vector3(4.5, 0.06, 0.05), Basis(), Color("f5c542"))
	for cx in [-1.85, -1.38, -0.91, 0.91, 1.38, 1.85]:
		for cy in [0.38, 0.76, 1.14, 1.52]:
			met.obox(Vector3(cx, cy, 0.36), Vector3(0.43, 0.35, 0.03), Basis(), door)
			m.obox(Vector3(cx + 0.165, cy, 0.385), Vector3(0.03, 0.1, 0.03), Basis(), dark)
	m.obox(Vector3(0, 0.95, 0.36), Vector3(1.0, 1.6, 0.06), Basis(), dark)
	met.obox(Vector3(0, 0.88, 0.4), Vector3(0.34, 0.3, 0.05), Basis(), door)
	m.obox(Vector3(0, 0.55, 0.4), Vector3(0.42, 0.08, 0.04), Basis(), Color("f5c542"))
	var scr := CityMesh.new()
	scr.obox(Vector3(0, 1.32, 0.4), Vector3(0.62, 0.46, 0.02), Basis(), Color("1b3a4a"))
	var mi := MeshInstance3D.new()
	mi.mesh = VegMesh.build([[m, mats.paint], [met, mats.iron], [scr, mats.screen]])
	root.add_child(mi)
	nodes.append(mi)
	var l := Label3D.new()
	l.text = str(p.get("name", "PaketBox 24/7"))
	l.font_size = 64
	l.pixel_size = 0.005
	l.modulate = Color("f5c542")
	l.position = Vector3(0, 1.95, 0.4)
	l.visibility_range_end = 60.0
	root.add_child(l)
	labels.append(l)
	var r: Dictionary = p.rect
	builder._collider(r.minX, 0.0, r.minZ, r.maxX, 2.3, r.maxZ)
	stats.colliders += 1


## Geparkte Autos (Modelle: CarFleet im Verkehr, G7) – Kollision als Quader
func _parked_colliders() -> void:
	for pc in street.get("parkedCars", []):
		var r: Dictionary = pc.rect
		builder._collider(r.minX, 0.0, r.minZ, r.maxX, 1.5, r.maxZ)
		stats.colliders += 1


func _commit() -> void:
	for key: String in _groups.keys():
		var list: Array = _groups[key]
		var variant := key.get_slice("|", 0)
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = _mesh(variant)
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, list[i])
		var mmi := MultiMeshInstance3D.new()
		mmi.name = "Moebel_" + key.replace("|", "_").replace(":", "_").replace("-", "m")
		mmi.multimesh = mm
		mmi.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
		add_child(mmi)
		nodes.append(mmi)
		stats.multimeshes += 1


## Sichtweite: Möbel nur in der Nähe (Kachelmitte), Beschriftungen nah
func set_view_distance(view: float) -> void:
	for n in nodes:
		if n is MultiMeshInstance3D:
			n.visibility_range_end = clampf(view * 0.35, 120.0, 260.0) + CELL * 0.7
			n.visibility_range_end_margin = 10.0
