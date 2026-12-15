class_name Residential
extends Node3D
## Wohnsiedlung „Rosenhang“ (G9) – Port von buildResidential (src/world/rooms/residential.ts):
##  - Außenansicht aus dem Hauptspiel (core/exportResidential.ts → residential.bin/residential_geo.json): Häuser mit
##    Wänden und Fensteröffnungen, Sattel-/Flachdächer, Türen, Vordächer mit Leuchten, Garagen, Gartenhäuser,
##    Terrassen, Zufahrten, Mülltonnen, Briefkästen, Wege, Spielplätze, Bänke, Zäune, Mauern – mit den
##    PBR-Materialien der Godot-Welt; Hecken, Büsche und Bäume baut die Vegetation (G6a),
##  - Fensterscheiben und Lichtflecken als Instanzen: Licht je Raum nach dem Tagesablauf der Bewohner (Kern:
##    core.residentialLights), Fernseher flackern bläulich, Vordachleuchten nachts an,
##  - Innenräume der nahen Häuser (Quader mit eingerechneter Schattierung, unbeleuchtet gerendert): Licht an /
##    Tageslicht / dunkel / Fernsehlicht je Raum, Bildschirme laufen bei Fernsehen bzw. Arbeit am PC,
##  - Kollision (Häuser, Garagen, Zäune, Hecken, Mülltonnen, Bänke, Bäume), Klingelschild lesen und klingeln.

const GEO_FILE := "res://data/residential_geo.json"
const BIN_FILE := "res://assets/models/residential.bin"
const DATA_FILE := "res://data/residential.json"
const LOAD_R := 38.0
const DROP_R := 55.0
const MAX_LOADED := 8
## Bereich der Siedlung (Aktualisierung nur in der Nähe, wie im Hauptspiel)
const AREA := Rect2(30, 60, 440, 240)
const MODE_COL := {"lit": Color(1.0, 0.9, 0.74), "day": Color(0.62, 0.64, 0.66), "dark": Color(0.03, 0.032, 0.04), "tv": Color(0.3, 0.38, 0.6)}

var ok := false
var data: Dictionary
var geo: Dictionary
var houses: Array = []
var house_by_id := {}
var windows: Array = []           ## alle Fenster (Reihenfolge wie RES_WINDOWS)
var win_house: PackedStringArray = []
var lit := PackedByteArray()
var tv := PackedByteArray()
var units := {}                   ## Wohnung → {act, lit: [Raumarten]}
var night := 0.0
var lights_minute := -1
## G9d: Einbruch – planbar (nachts), gekippte Fenster, erzwungenes Raumlicht, Hauskollision je Haus
var can_plan := false
var tilted: Array = []
var light_override := {}           ## "Wohnung:Raumart" → an/aus
var house_shapes := {}             ## Haus → CollisionShape3D
signal lights_changed
var is_dark := false
## G11: Verdecker je Haus (Haus-ID → OccluderInstance3D); aus, solange der Innenraum geladen ist (Fenster)
var occluders := {}
var loaded := {}                  ## Haus → {node, rooms: [[MeshInstance3D, room]], screens: [[MeshInstance3D, kind, room]]}
var core_call: Callable
var player_provider: Callable = func() -> Vector3: return Vector3.ZERO
var stats := {"meshes": 0, "triangles": 0, "colliders": 0, "build_ms": 0}
var _bin: PackedByteArray
var _glass: MultiMesh
var _pools: MultiMesh
var _pool_win: PackedInt32Array = []
var _glass_xf: Array[Transform3D] = []
var _lamp_mat: StandardMaterial3D
var _room_mat: ShaderMaterial
var _screen_mat: ShaderMaterial
var _iglass_mat: StandardMaterial3D
var _scan := 0.0
var _flick := 0.0
var _polling := false
var _plate_read := {}             ## Haus → Zeit des Lesens (danach klingelt E)


func setup(body: StaticBody3D) -> void:
	var t0 := Time.get_ticks_msec()
	name = "Wohnsiedlung"
	data = Vegetation._load_json(DATA_FILE)
	geo = Vegetation._load_json(GEO_FILE)
	if data.is_empty() or geo.is_empty() or not FileAccess.file_exists(BIN_FILE):
		push_warning("[Siedlung] Daten fehlen (npm run world:export)")
		return
	_bin = FileAccess.get_file_as_bytes(BIN_FILE)
	if _bin.size() != int(geo.get("bytes", -1)):
		push_warning("[Siedlung] residential.bin passt nicht zum Inhaltsverzeichnis")
		return
	houses = data.houses
	for h in houses:
		house_by_id[h.id] = h
		for w in h.windows:
			windows.append(w)
			win_house.append(str(h.id))
	lit.resize(windows.size())
	tv.resize(windows.size())
	_materials()
	_build_exterior()
	_build_windows()
	_build_occluders()
	_build_colliders(body)
	_build_plates()
	stats.build_ms = Time.get_ticks_msec() - t0
	ok = true


func _floats(a: Dictionary) -> PackedFloat32Array:
	var o := int(a.offset)
	return _bin.slice(o, o + int(a.count) * 4).to_float32_array()


# ------------------------------------------------------------------ Materialien
func _std(surface: String, rough: float, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	m.roughness = rough
	m.metallic = metal
	if surface != "":
		MaterialLibrary.apply(m, surface, Color.WHITE)
		m.roughness = rough if surface in ["wall", "curb"] else m.roughness
	return m


var mats := {}


func _materials() -> void:
	mats.plaster = _std("wall", 0.92)
	mats.roof = _std("roof_tile", 0.78)
	mats.trim = _std("", 0.55)
	mats.wood = _std("furn_wood", 0.7)
	mats.stone = _std("curb", 0.9)
	mats.paving = _std("paving", 0.9)
	mats.metal = _std("", 0.45, 0.35)
	var dark := _std("", 0.15, 0.5)
	dark.albedo_color = Color("1c2229")
	mats.dark = dark
	mats.sand = _std("", 1.0)
	mats.foliage = _std("", 0.8)
	_lamp_mat = StandardMaterial3D.new()
	_lamp_mat.albedo_color = Color("fff3dc")
	_lamp_mat.emission_enabled = true
	_lamp_mat.emission = Color("ffd59a")
	_lamp_mat.emission_energy_multiplier = 0.0
	mats.lamp = _lamp_mat
	var picket := StandardMaterial3D.new()
	picket.albedo_texture = _picket_texture()
	picket.alpha_scissor_threshold = 0.5
	picket.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	picket.cull_mode = BaseMaterial3D.CULL_DISABLED
	picket.roughness = 0.7
	picket.vertex_color_use_as_albedo = true
	mats.picket = picket
	_room_mat = ShaderMaterial.new()
	_room_mat.shader = load("res://scripts/residential/interior_room.gdshader")
	_screen_mat = _room_mat
	_iglass_mat = StandardMaterial3D.new()
	_iglass_mat.albedo_color = Color(0.81, 0.88, 0.92, 0.14)
	_iglass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_iglass_mat.roughness = 0.04
	_iglass_mat.metallic = 0.4
	_iglass_mat.cull_mode = BaseMaterial3D.CULL_DISABLED


## Lattenzaun: 4 Latten je Meter mit Spitze, zwei Querriegel (wie picketTex)
static func _picket_texture() -> ImageTexture:
	var img := Image.create(128, 64, true, Image.FORMAT_RGBA8)
	img.fill(Color(0, 0, 0, 0))
	var c := Color("f4f2ec")
	for i in 4:
		var x0 := i * 32 + 6
		var lw := 32 - 14
		for y in 64:
			for x in range(x0, x0 + lw):
				var tip := 10 - absf(x - (x0 + lw / 2.0)) * 8.0 / (lw / 2.0)
				if y >= tip:
					img.set_pixel(x, y, c)
	for y in [int(64 * 0.3), int(64 * 0.75)]:
		for yy in range(y, y + 5):
			for x in 128:
				img.set_pixel(x, yy, c)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


# ------------------------------------------------------------------ Außenansicht
func _build_exterior() -> void:
	var no_shadow := ["paving", "lamp", "sand"]
	for e in geo.exterior:
		var p := _floats(e.position)
		var n := _floats(e.normal)
		var uv := _floats(e.uv)
		var c := _floats(e.color)
		var vn := int(e.vertices)
		var pv := PackedVector3Array()
		var nv := PackedVector3Array()
		var uvv := PackedVector2Array()
		var cv := PackedColorArray()
		pv.resize(vn)
		nv.resize(vn)
		uvv.resize(vn)
		cv.resize(vn)
		# Three.js-Umlauf → Godot: je Dreieck 2. und 3. Ecke tauschen
		for t in range(0, vn, 3):
			for k in 3:
				var src := t + ([0, 2, 1][k] as int)
				var dst := t + k
				pv[dst] = Vector3(p[src * 3], p[src * 3 + 1], p[src * 3 + 2])
				nv[dst] = Vector3(n[src * 3], n[src * 3 + 1], n[src * 3 + 2])
				uvv[dst] = Vector2(uv[src * 2], 1.0 - uv[src * 2 + 1])
				cv[dst] = Color(c[src * 3], c[src * 3 + 1], c[src * 3 + 2])
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = pv
		arr[Mesh.ARRAY_NORMAL] = nv
		arr[Mesh.ARRAY_TEX_UV] = uvv
		arr[Mesh.ARRAY_COLOR] = cv
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		var mi := MeshInstance3D.new()
		mi.name = "%s_%d_%d" % [e.key, e.tile[0], e.tile[1]]
		mi.mesh = mesh
		mi.material_override = mats.get(e.key, mats.trim)
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if e.key in no_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		add_child(mi)
		stats.meshes += 1
		stats.triangles += vn / 3


## G11: Quader-Verdecker je Haus (Grundfläche leicht eingerückt, bis zur Traufe) – verdeckt dahinterliegende Häuser,
## Gärten und Vegetation; bei geladenem Innenraum aus, damit man durch die Fenster hineinsieht
func _build_occluders() -> void:
	for h in houses:
		var r: Dictionary = h.rect
		var top := float(h.get("plinth", 0.3)) + float(h.get("floors", 2)) * float(h.get("floorH", 2.85))
		var bo := BoxOccluder3D.new()
		bo.size = Vector3(float(r.maxX) - float(r.minX) - 0.4, top, float(r.maxZ) - float(r.minZ) - 0.4)
		var occ := OccluderInstance3D.new()
		occ.name = "Verdecker_%s" % h.id
		occ.occluder = bo
		occ.position = Vector3((float(r.minX) + float(r.maxX)) / 2.0, top / 2.0, (float(r.minZ) + float(r.maxZ)) / 2.0)
		add_child(occ)
		occluders[str(h.id)] = occ


# ------------------------------------------------------------------ Fenster
func _build_windows() -> void:
	var q := QuadMesh.new()
	q.size = Vector2.ONE
	var gm := StandardMaterial3D.new()
	gm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	gm.vertex_color_use_as_albedo = true
	q.material = gm
	_glass = MultiMesh.new()
	_glass.transform_format = MultiMesh.TRANSFORM_3D
	_glass.use_colors = true
	_glass.mesh = q
	_glass.instance_count = windows.size()
	var pq := QuadMesh.new()
	pq.size = Vector2.ONE
	pq.orientation = PlaneMesh.FACE_Y
	var pm := StandardMaterial3D.new()
	pm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	pm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	pm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pm.vertex_color_use_as_albedo = true
	pm.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	var g := Gradient.new()
	g.offsets = PackedFloat32Array([0.0, 0.5, 1.0])
	g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.35), Color(1, 1, 1, 0)])
	var gt := GradientTexture2D.new()
	gt.gradient = g
	gt.fill = GradientTexture2D.FILL_RADIAL
	gt.fill_from = Vector2(0.5, 0.2)
	gt.fill_to = Vector2(0.5, 0.95)
	pm.albedo_texture = gt
	pq.material = pm
	_pools = MultiMesh.new()
	_pools.transform_format = MultiMesh.TRANSFORM_3D
	_pools.use_colors = true
	_pools.mesh = pq
	var ground_floor := 0
	for w in windows:
		if int(w.floor) == 0:
			ground_floor += 1
	_pools.instance_count = ground_floor
	for i in windows.size():
		var w: Dictionary = windows[i]
		var basis := Basis(Vector3.UP, atan2(float(w.nx), float(w.nz)))
		var xf := Transform3D(basis.scaled(Vector3(float(w.w), float(w.h), 1.0)), Vector3(float(w.x) + float(w.nx) * 0.01, float(w.y), float(w.z) + float(w.nz) * 0.01))
		_glass_xf.append(xf)
		_glass.set_instance_transform(i, xf)
		_glass.set_instance_color(i, Color(0.2, 0.24, 0.28))
		if int(w.floor) == 0:
			var pi := _pool_win.size()
			_pools.set_instance_transform(pi, Transform3D(basis.scaled(Vector3(float(w.w) * 1.8, 1.0, 2.4)), Vector3(float(w.x) + float(w.nx) * 1.3, 0.07, float(w.z) + float(w.nz) * 1.3)))
			_pools.set_instance_color(pi, Color(0, 0, 0))
			_pool_win.append(i)
	var gi := MultiMeshInstance3D.new()
	gi.name = "Fensterscheiben"
	gi.multimesh = _glass
	gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(gi)
	var pi2 := MultiMeshInstance3D.new()
	pi2.name = "Lichtflecken"
	pi2.multimesh = _pools
	pi2.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(pi2)


## Fensterfarben aus dem Lichtzustand (wie refreshLights)
func refresh_lights() -> void:
	var wv: Array = geo.get("windows", [])
	var day_glass := Color(0.13, 0.17, 0.22)
	var night_glass := Color(0.025, 0.03, 0.045)
	for i in windows.size():
		var v: Array = wv[i] if i < wv.size() else [0, 1.0, 0.5]
		var on := lit[i] == 1
		var w: Dictionary = windows[i]
		if w.get("unit") != null and light_override.has("%s:%s" % [w.unit, w.room]):
			on = bool(light_override["%s:%s" % [w.unit, w.room]])
		var col: Color
		if on and tv[i] == 0:
			var k := (0.55 if int(v[0]) == 1 else 1.0) * float(v[1]) * (0.4 + 0.5 * night)
			col = Color(1.0 * k, (0.74 + float(v[2]) * 0.1) * k, (0.42 + float(v[2]) * 0.12) * k)
		elif not on:
			col = day_glass.lerp(night_glass, night) * (0.85 + float(v[2]) * 0.3)
			col.a = 1.0
		else:
			continue
		_glass.set_instance_color(i, col)
	for pi in _pool_win.size():
		var wi := _pool_win[pi]
		var k := 0.32 * night if lit[wi] == 1 and tv[wi] == 0 else 0.0
		_pools.set_instance_color(pi, Color(1.0 * k, 0.75 * k, 0.45 * k))
	_lamp_mat.emission_energy_multiplier = 1.6 * night if night > 0.3 else 0.0
	for id in loaded:
		_apply_interior(id)


## Lichtzustand übernehmen (Antwort von core.residentialLights)
func set_lights(r: Dictionary) -> void:
	var ls: String = r.get("lit", "")
	var ts: String = r.get("tv", "")
	for i in mini(windows.size(), ls.length()):
		lit[i] = 1 if ls[i] == "1" else 0
		tv[i] = 1 if i < ts.length() and ts[i] == "1" else 0
	units = r.get("units", {})
	can_plan = bool(r.get("canPlan", false))
	tilted = r.get("tilted", [])
	is_dark = bool(r.get("dark", night > 0.35))
	lights_minute = int(r.get("minute", -1))
	refresh_lights()
	lights_changed.emit()


func lit_windows() -> int:
	var n := 0
	for v in lit:
		n += v
	return n


# ------------------------------------------------------------------ Innenräume
func _box_mesh(d: Dictionary) -> ArrayMesh:
	var f := _floats(d.data)
	var pv := PackedVector3Array()
	var nv := PackedVector3Array()
	var cv := PackedColorArray()
	var faces := [
		[Vector3(0, 1, 0), 1.0, [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
		[Vector3(0, -1, 0), 0.55, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
		[Vector3(0, 0, 1), 0.86, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
		[Vector3(0, 0, -1), 0.8, [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
		[Vector3(1, 0, 0), 0.92, [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]],
		[Vector3(-1, 0, 0), 0.74, [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
	]
	for b in range(0, f.size(), 9):
		var lo := Vector3(f[b], f[b + 1], f[b + 2])
		var hi := Vector3(f[b + 3], f[b + 4], f[b + 5])
		var col := Color(f[b + 6], f[b + 7], f[b + 8])
		for fc in faces:
			var c: Color = col * float(fc[1])
			c.a = 1.0
			var v: Array = fc[2]
			# Three.js-Reihenfolge 0,1,2,0,2,3 → Godot 0,2,1,0,3,2
			for i: int in [0, 2, 1, 0, 3, 2]:
				var s: Array = v[i]
				pv.append(Vector3(hi.x if s[0] == 1 else lo.x, hi.y if s[1] == 1 else lo.y, hi.z if s[2] == 1 else lo.z))
				nv.append(fc[0])
				cv.append(c)
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pv
	arr[Mesh.ARRAY_NORMAL] = nv
	arr[Mesh.ARRAY_COLOR] = cv
	var mesh := ArrayMesh.new()
	if pv.size() > 0:
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return mesh


func _mi(mesh: ArrayMesh, mat: Material, parent: Node3D) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


## Gerät mitgenommen (Einbruch): wird beim Laden ausgelassen
var taken := {}


func load_interior(id: String) -> void:
	if loaded.has(id):
		return
	var h: Dictionary = house_by_id.get(id, {})
	var d: Dictionary = (geo.interiors as Dictionary).get(id, {})
	if h.is_empty() or d.is_empty():
		return
	var node := Node3D.new()
	node.name = "Innen_%s" % id
	add_child(node)
	var room_by_id := {}
	for r in h.rooms:
		room_by_id[r.id] = r
	var rooms: Array = []
	var screens: Array = []
	for r in d.rooms:
		rooms.append([_mi(_box_mesh(r), _room_mat, node), room_by_id.get(r.id, {})])
	for dv in d.devices:
		if taken.has(dv.id):
			continue
		rooms.append([_mi(_box_mesh(dv), _room_mat, node), room_by_id.get(dv.room, {})])
		for k in ["tv", "monitor"]:
			if dv[k] != null:
				screens.append([_mi(_box_mesh(dv[k]), _screen_mat, node), k, room_by_id.get(dv.room, {})])
	for s in d.screens:
		screens.append([_mi(_box_mesh(s), _screen_mat, node), s.kind, room_by_id.get(s.room, {})])
	_mi(_box_mesh(d.glass), _iglass_mat, node)
	loaded[id] = {"node": node, "rooms": rooms, "screens": screens}
	if occluders.has(id):
		(occluders[id] as Node3D).visible = false
	_set_glass(id, false)
	_apply_interior(id)


func unload_interior(id: String) -> void:
	if not loaded.has(id):
		return
	(loaded[id].node as Node).queue_free()
	loaded.erase(id)
	if occluders.has(id):
		(occluders[id] as Node3D).visible = true
	_set_glass(id, true)


func _set_glass(id: String, show: bool) -> void:
	for i in windows.size():
		if win_house[i] == id:
			_glass.set_instance_transform(i, _glass_xf[i] if show else Transform3D(Basis().scaled(Vector3.ZERO), _glass_xf[i].origin))


func _dark() -> bool:
	return is_dark or night > 0.35


## Raumlicht und Bildschirme nach Tagesablauf (wie applyInterior)
func _apply_interior(id: String) -> void:
	var li: Dictionary = loaded[id]
	var dark := _dark()
	for e in li.rooms:
		var room: Dictionary = e[1]
		var mode := "dark" if dark else "day"
		if room.get("unit") != null:
			var u: Dictionary = units.get(str(room.unit), {})
			var ok_lit: bool = (u.get("lit", []) as Array).has(room.kind)
			var ok_key := "%s:%s" % [room.unit, room.kind]
			if light_override.has(ok_key):
				ok_lit = bool(light_override[ok_key])
			if ok_lit:
				mode = "tv" if room.kind == "wohnen" and u.get("act", "") == "tv" else "lit"
		else:
			for i in windows.size():
				var w: Dictionary = windows[i]
				if win_house[i] == id and w.room == "treppe" and int(w.floor) == int(room.floor) and lit[i] == 1:
					mode = "lit"
		var c: Color = MODE_COL[mode]
		(e[0] as MeshInstance3D).set_instance_shader_parameter("light_col", Vector3(c.r, c.g, c.b))
		(e[0] as MeshInstance3D).set_meta("mode", mode)
	for e in li.screens:
		var room: Dictionary = e[2]
		var act := ""
		if room.get("unit") != null:
			act = str((units.get(str(room.unit), {}) as Dictionary).get("act", ""))
		var on := act == "tv" if e[1] == "tv" else act == "pc"
		var c := (Color("8fb4ff") if e[1] == "tv" else Color("d2e4ff")) if on else Color("050608")
		var lin := c.srgb_to_linear()
		(e[0] as MeshInstance3D).set_instance_shader_parameter("light_col", Vector3(lin.r, lin.g, lin.b))
		(e[0] as MeshInstance3D).set_meta("on", on)


func _scan_interiors(p: Vector3) -> void:
	var near: Array = []
	for h in houses:
		var r: Dictionary = h.rect
		var d := Vector2(maxf(maxf(float(r.minX) - p.x, 0.0), p.x - float(r.maxX)), maxf(maxf(float(r.minZ) - p.z, 0.0), p.z - float(r.maxZ))).length()
		near.append([d, str(h.id)])
	near.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0])
	for n in near:
		if n[0] > DROP_R and loaded.has(n[1]):
			unload_interior(n[1])
	for n in near:
		if n[0] <= LOAD_R and not loaded.has(n[1]):
			if loaded.size() >= MAX_LOADED:
				var far_id := ""
				var far_d := -1.0
				for m in near:
					if loaded.has(m[1]) and m[0] > far_d:
						far_d = m[0]
						far_id = m[1]
				if far_d <= n[0]:
					return
				unload_interior(far_id)
			load_interior(n[1])
			return


# ------------------------------------------------------------------ Kollision
func _build_colliders(body: StaticBody3D) -> void:
	var heights := {"house": 0.0, "garage": 2.6, "shed": 2.1, "bin": 1.2, "fence": 1.4, "bench": 0.5, "tree": 3.0}
	var eaves := {}
	for h in houses:
		eaves[Vector4(h.rect.minX, h.rect.minZ, h.rect.maxX, h.rect.maxZ)] = float(h.eaves)
	for c in geo.get("colliders", []):
		var r := Vector4(c[0], c[1], c[2], c[3])
		var hgt: float = heights.get(str(c[4]), 1.5)
		if str(c[4]) == "house":
			hgt = 7.0
			for k: Vector4 in eaves:
				if k.is_equal_approx(r):
					hgt = eaves[k]
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(maxf(r.z - r.x, 0.05), hgt, maxf(r.w - r.y, 0.05))
		cs.shape = bs
		cs.position = Vector3((r.x + r.z) / 2.0, hgt / 2.0, (r.y + r.w) / 2.0)
		body.add_child(cs)
		if str(c[4]) == "house":
			for hh in houses:
				if absf(float(hh.rect.minX) - r.x) < 0.05 and absf(float(hh.rect.minZ) - r.y) < 0.05:
					house_shapes[str(hh.id)] = cs
		stats.colliders += 1


# ------------------------------------------------------------------ Klingelschilder
class DoorPlate:
	extends Node3D
	var res: Residential
	var house_id := ""
	var label := ""
	var point := Vector3.ZERO

	func interact_point() -> Vector3:
		return point

	func interact_reach() -> float:
		return 2.4

	func interact_prompt(_p: Node) -> String:
		if res.plate_recent(house_id):
			return "Klingeln – %s" % label
		return "Klingelschild lesen – %s" % label

	func interact() -> void:
		res.door_action(house_id, "ring" if res.plate_recent(house_id) else "plate")


var plates := {}


func _build_plates() -> void:
	for h in houses:
		var f: Dictionary = h.frame
		var u := float(h.doorU) - 0.2
		var v := float(h.body.v0) - 0.2
		var dp := DoorPlate.new()
		dp.res = self
		dp.house_id = str(h.id)
		dp.label = "%s %s" % [h.street, int(h.number)]
		dp.name = "Klingel_%s" % h.id
		dp.point = Vector3(float(f.cx) + float(f.ax) * u + float(f.ix) * v, float(h.plinth) + 1.15, float(f.cz) + float(f.az) * u + float(f.iz) * v)
		dp.position = dp.point
		dp.add_to_group("interactable")
		add_child(dp)
		plates[dp.house_id] = dp


func plate_recent(id: String) -> bool:
	return _plate_read.has(id) and Time.get_ticks_msec() - int(_plate_read[id]) < 8000


## Klingelschild lesen bzw. klingeln (Texte vom Kern, wie im Hauptspiel)
signal door_message(title: String, text: String)


func door_action(id: String, action: String) -> void:
	var h: Dictionary = house_by_id.get(id, {})
	if h.is_empty():
		return
	if action == "plate":
		_plate_read[id] = Time.get_ticks_msec()
	if not core_call.is_valid():
		door_message.emit("%s %s" % [h.street, int(h.number)], "Niemand zu sprechen (Spielkern nicht verbunden).")
		return
	var r: Dictionary = await core_call.call("core.residentialDoor", [id, action])
	if not r.get("ok", false):
		door_message.emit("%s %s" % [h.street, int(h.number)], str(r.get("error", "")))
		return
	var v: Dictionary = r.value
	if action == "plate":
		var names: PackedStringArray = []
		for n in v.get("names", []):
			names.append("%s: %s" % [n.label, n.name] if str(n.label) != "" else str(n.name))
		var seen := 0
		for i in windows.size():
			if win_house[i] == id and lit[i] == 1:
				seen += 1
		var lights := ("%d Fenster sind beleuchtet." % seen) if seen > 0 else "Alle Fenster sind dunkel."
		door_message.emit(str(v.title), "%s · %s\n%s\nE – Klingeln" % [v.subtitle, " · ".join(names), lights])
	else:
		door_message.emit(str(v.title), str(v.text))


# ------------------------------------------------------------------ je Bild
## G10: Pegel von Fernseher und Musik aus geladenen Wohnungen in der Nähe (wie residents.soundLevels im Hauptspiel)
func sound_levels(pos: Vector3) -> Dictionary:
	var tv_ := 0.0
	var music := 0.0
	if pos.z < 60.0 or pos.z > 300.0 or pos.y < -5.0:
		return {"tv": 0.0, "music": 0.0}
	for id in loaded:
		var h: Dictionary = house_by_id.get(id, {})
		if h.is_empty():
			continue
		var r: Dictionary = h.rect
		var cx := (float(r.minX) + float(r.maxX)) / 2.0
		var cz := (float(r.minZ) + float(r.maxZ)) / 2.0
		var in_house := pos.x > float(r.minX) and pos.x < float(r.maxX) and pos.z > float(r.minZ) and pos.z < float(r.maxZ)
		var d := maxf(1.0, Vector2(cx - pos.x, cz - pos.z).length() - 4.0)
		var k := (1.0 if in_house else 0.35) / (1.0 + d * d / 30.0)
		for u in h.units:
			var st: Dictionary = units.get(str(u.id), {})
			if st.get("act", "") == "tv":
				tv_ = maxf(tv_, k)
			if st.get("music", false):
				music = maxf(music, k)
	return {"tv": minf(1.0, tv_), "music": minf(1.0, music)}


func _process(delta: float) -> void:
	if not ok:
		return
	var p: Vector3 = player_provider.call()
	if not AREA.has_point(Vector2(p.x, p.z)):
		for id in loaded.keys():
			unload_interior(id)
		return
	_poll_lights()
	_scan -= delta
	if _scan <= 0.0:
		_scan = 0.35
		_scan_interiors(p)
	# Fernseher flackern (bläulich, unregelmäßig)
	_flick -= delta
	if _flick <= 0.0:
		_flick = 0.08 + randf() * 0.25
		for i in windows.size():
			if tv[i] == 1:
				var k := (0.35 + randf() * 0.75) * (0.5 + 0.8 * night)
				_glass.set_instance_color(i, Color(0.45 * k, 0.6 * k, 1.0 * k))
		var k2 := 0.55 + randf() * 0.6
		for id in loaded:
			for e in loaded[id].rooms:
				var mi: MeshInstance3D = e[0]
				if mi.get_meta("mode", "") == "tv":
					mi.set_instance_shader_parameter("light_col", Vector3(0.26 * k2, 0.33 * k2, 0.55 * k2))
			for e in loaded[id].screens:
				var mi2: MeshInstance3D = e[0]
				if e[1] == "tv" and mi2.get_meta("on", false):
					mi2.set_instance_shader_parameter("light_col", Vector3(0.5 * k2, 0.65 * k2, 1.0 * k2))


## Licht einmal je Spielminute beim Kern abfragen
func _poll_lights() -> void:
	if _polling or not core_call.is_valid():
		return
	var t: Dictionary = CoreClient.state.get("time", {})
	var m := (int(t.get("day", 1)) - 1) * 1440 + int(t.get("minute", 0))
	if m == lights_minute or t.is_empty():
		return
	_polling = true
	var r: Dictionary = await core_call.call("core.residentialLights", [])
	_polling = false
	if r.get("ok", false):
		set_lights(r.value)
	else:
		lights_minute = m


## G9d: Hauskollision ab-/anschalten (Einbruch: ersetzt durch Wände, Türen, Möbel)
func set_house_solid(id: String, on: bool) -> void:
	var cs: CollisionShape3D = house_shapes.get(id)
	if cs:
		cs.disabled = not on


## G9d: Raumlicht einer Wohnung erzwingen (Bewohner wacht auf) bzw. freigeben (null)
func set_room_light(unit: String, kind: String, on: Variant) -> void:
	var key := "%s:%s" % [unit, kind]
	if on == null:
		light_override.erase(key)
	else:
		light_override[key] = bool(on)
	refresh_lights()
