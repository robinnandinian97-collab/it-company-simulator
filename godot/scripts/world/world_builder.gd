class_name WorldBuilder
extends RefCounted
## Baut die 3D-Welt aus den gemeinsamen Weltdaten (res://data/world.json = Export von src/data/building.ts und
## src/data/city.ts, siehe `npm run world:export`). Spiellogik enthält die Welt nicht – sie zeigt nur, was die
## Daten und der Spielkern vorgeben (z. B. gesperrte Türen nicht angemieteter Ausbauflächen).

const WORLD_FILE := "res://data/world.json"
const WORLD_VERSION := 1

var data: Dictionary
var building: Dictionary
var city: Dictionary
var root: Node3D
var body: StaticBody3D
var kit := WorldKit.new()
## Türen des Gebäudes (Drehtüren, Schiebetür am Eingang)
var doors: Array[Door] = []
## Tragbare Kartons
var carriables: Array[Carriable] = []
## G4: Einrichtung des Stammgebäudes aus dem Export des Hauptspiels (sonst null)
var company_interior: CompanyInterior
## G6a: Vegetation (Bäume, Hecken, Sträucher, Beete, Gras) – ersetzt die früheren Grundkörper
var vegetation: Vegetation
## G6: Fassaden-Bausatz (Stadtgebäude) und Straßenraum (Möbel, Schachtdeckel, Parkplätze, Paketstation)
var facades: FacadeKit
var streetscape: Streetscape
var street: Dictionary = {}
var facade_nodes := {"near": [], "far": [], "labels": []}
## Vergleichsbilder: --fassaden=alt (Texturboxen wie vor G6), --strassenraum=aus
var use_facades := true
var use_streetscape := true
var use_export := false
var stats := {"meshes": 0, "shapes": 0, "labels": 0, "lights": 0, "multimesh_instances": 0, "build_ms": 0, "furniture": 0, "occluders": 0}
## Phase 10: Laternenköpfe (Nachtlichter), weit sichtbare Instanzen (Sichtweite), Verdecker (Occlusion Culling)
var lamp_heads: Array[Vector3] = []
var far_nodes: Array[GeometryInstance3D] = []
var occluders: Array[OccluderInstance3D] = []


static func load_data() -> Dictionary:
	var f := FileAccess.open(WORLD_FILE, FileAccess.READ)
	if f == null:
		push_error("Weltdaten fehlen: %s (npm run world:export)" % WORLD_FILE)
		return {}
	var d: Variant = JSON.parse_string(f.get_as_text())
	if not d is Dictionary or int(d.get("version", 0)) != WORLD_VERSION:
		push_error("Weltdaten haben ein unbekanntes Format")
		return {}
	return d


func build(parent: Node3D) -> Node3D:
	var t0 := Time.get_ticks_msec()
	data = load_data()
	building = data.get("building", {})
	city = data.get("city", {})
	root = Node3D.new()
	root.name = "World"
	parent.add_child(root)
	body = StaticBody3D.new()
	body.name = "Collision"
	root.add_child(body)
	# Boden überall (begehbar): große, 2 m dicke Platte statt unendlicher Ebene – darunter liegt der Keller (G9c),
	# eine Weltgrenze-Ebene würde alles darunter nach oben drücken
	var ground := CollisionShape3D.new()
	var slab := BoxShape3D.new()
	slab.size = Vector3(6000.0, 2.0, 6000.0)
	ground.shape = slab
	ground.position = Vector3(240.0, -1.0, 0.0)
	body.add_child(ground)

	# G4: Einrichtung des Stammgebäudes 1:1 aus dem Hauptspiel (Export), sonst die vereinfachte Godot-Einrichtung
	use_export = CompanyInterior.available() and not "--interior=godot" in OS.get_cmdline_user_args()
	_build_building()
	# G4b: Anbau nach Spielstand aus dem Export (Annex in world_main), sonst vereinfacht
	stats.furniture = Interior.new(self).furnish(not use_export, not (use_export and Annex.available()))
	if use_export:
		company_interior = CompanyInterior.new()
		company_interior.build(root, body)
		stats.furniture += company_interior.stats.parts
		stats.lights += company_interior.stats.lights
		stats.meshes += company_interior.stats.meshes
	_build_grounds()
	_build_city()
	if use_streetscape:
		streetscape = Streetscape.new()
		root.add_child(streetscape)
		streetscape.build(self, street)
	vegetation = Vegetation.new()
	root.add_child(vegetation)
	vegetation.build(self)
	_carriables()
	var geo := Node3D.new()
	geo.name = "Geometry"
	root.add_child(geo)
	stats.meshes += kit.commit(geo)
	vegetation.finish(geo)
	if facades:
		facade_nodes = facades.commit(root, _facade_materials(), func(k: String) -> Material: return kit.material(k))
		stats.meshes += facade_nodes.near.size() + facade_nodes.far.size()
	stats.shapes = body.get_child_count()
	stats.build_ms = Time.get_ticks_msec() - t0
	return root


## ---------------------------------------------------------------- Hilfen
func _collider(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float) -> CollisionShape3D:
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(x1 - x0, y1 - y0, z1 - z0)
	cs.shape = bs
	cs.position = Vector3((x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0)
	body.add_child(cs)
	return cs


func _label(text: String, pos: Vector3, rot_y: float, size := 64, color := Color.WHITE, range_end := 80.0) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font_size = size
	l.pixel_size = 0.005
	l.modulate = color
	l.outline_size = 8
	l.outline_modulate = Color(0, 0, 0, 0.6)
	l.position = pos
	l.rotation.y = rot_y
	l.visibility_range_end = range_end
	l.double_sided = false
	root.add_child(l)
	stats.labels += 1
	return l


## Wandabschnitt entlang der Achse (a0..a1 entlang, y0..y1 Höhe); Außenwände: innen Putz, außen Fassade
func _wall_piece(w: Dictionary, a0: float, a1: float, y0: float, y1: float) -> void:
	var t: float = building.wallThickness
	var f: float = w.fixed
	# G11: massive Wandstücke ab 0,4 m Breite/Höhe als Verdeckerfläche (Fenster/Durchgänge bleiben offen)
	if a1 - a0 >= 0.4 and y1 - y0 >= 0.4:
		if w.axis == "x":
			_wall_occ.append_array([Vector3(a0, y0, f), Vector3(a1, y0, f), Vector3(a1, y1, f), Vector3(a0, y1, f)])
		else:
			_wall_occ.append_array([Vector3(f, y0, a0), Vector3(f, y0, a1), Vector3(f, y1, a1), Vector3(f, y1, a0)])
	var key := "wall_server" if w.kind == "server" else "wall"
	if w.exterior:
		var fp: Dictionary = building.footprint
		var out := -1.0 if (f == fp.minZ or f == fp.minX) else 1.0
		var inner_key := key
		if w.axis == "x":
			kit.box(inner_key, a0, y0, minf(f, f - out * t / 2.0), a1, y1, maxf(f, f - out * t / 2.0))
			kit.box("facade_company", a0, y0, minf(f, f + out * t / 2.0), a1, y1, maxf(f, f + out * t / 2.0))
		else:
			kit.box(inner_key, minf(f, f - out * t / 2.0), y0, a0, maxf(f, f - out * t / 2.0), y1, a1)
			kit.box("facade_company", minf(f, f + out * t / 2.0), y0, a0, maxf(f, f + out * t / 2.0), y1, a1)
	else:
		if w.axis == "x":
			kit.box(key, a0, y0, f - t / 2.0, a1, y1, f + t / 2.0)
		else:
			kit.box(key, f - t / 2.0, y0, a0, f + t / 2.0, y1, a1)


func _wall_box(w: Dictionary, a0: float, a1: float, y0: float, y1: float, key: String, thick: float) -> void:
	var f: float = w.fixed
	if w.axis == "x":
		kit.box(key, a0, y0, f - thick / 2.0, a1, y1, f + thick / 2.0, false)
	else:
		kit.box(key, f - thick / 2.0, y0, a0, f + thick / 2.0, y1, a1, false)


func _wall_collider(w: Dictionary, a0: float, a1: float, y1: float) -> CollisionShape3D:
	var t: float = building.wallThickness
	var f: float = w.fixed
	if w.axis == "x":
		return _collider(a0, 0.0, f - t / 2.0, a1, y1, f + t / 2.0)
	return _collider(f - t / 2.0, 0.0, a0, f + t / 2.0, y1, a1)


## Verdeckerflächen des Firmengebäudes (je vier Eckpunkte), G11
var _wall_occ := PackedVector3Array()


## G11: ein Verdecker aus allen massiven Wandstücken und dem Dach – von innen wird die Stadt, Vegetation und der
## Verkehr hinter den Wänden nicht mehr gezeichnet, von außen die Einrichtung (Occlusion Culling der Kamera)
func _building_occluder() -> void:
	var fp: Dictionary = building.footprint
	var h: float = building.height
	_wall_occ.append_array([Vector3(fp.minX, h, fp.minZ), Vector3(fp.maxX, h, fp.minZ), Vector3(fp.maxX, h, fp.maxZ), Vector3(fp.minX, h, fp.maxZ)])
	var idx := PackedInt32Array()
	for q in range(0, _wall_occ.size(), 4):
		idx.append_array([q, q + 1, q + 2, q, q + 2, q + 3])
	var arr := ArrayOccluder3D.new()
	arr.set_arrays(_wall_occ, idx)
	var occ := OccluderInstance3D.new()
	occ.name = "Verdecker_Firmengebaeude"
	occ.occluder = arr
	root.add_child(occ)
	occluders.append(occ)
	stats.occluders += 1


## ---------------------------------------------------------------- Firmengebäude
func _build_building() -> void:
	var h: float = building.height
	var fp: Dictionary = building.footprint
	for r in building.rooms:
		kit.flat("floor:" + str(r.floor), r.minX, r.minZ, r.maxX, r.maxZ, 0.01)
		# Stammräume mit Export: Leuchten und Lichter kommen aus dem Hauptspiel (CompanyInterior)
		if use_export and not r.has("expansion"):
			continue
		var light := OmniLight3D.new()
		light.position = Vector3((r.minX + r.maxX) / 2.0, h - 0.4, (r.minZ + r.maxZ) / 2.0)
		# Reichweite passend zur Raumgröße (lange Räume wie der Flur: Mitte bis Ende), in der Ferne ausgeblendet
		light.omni_range = Vector2(r.maxX - r.minX, r.maxZ - r.minZ).length() * 0.55 + 1.0
		light.omni_attenuation = 0.8
		light.light_energy = 1.2
		light.distance_fade_enabled = true
		light.distance_fade_begin = 30.0
		light.distance_fade_length = 5.0
		light.light_color = Color("fff1dc")
		light.shadow_enabled = false
		root.add_child(light)
		stats.lights += 1
		# Deckenleuchten (sichtbar, leuchtend)
		var cx: float = (r.minX + r.maxX) / 2.0
		var cz: float = (r.minZ + r.maxZ) / 2.0
		kit.box("lamp", cx - 0.6, h - 0.05, cz - 0.6, cx + 0.6, h - 0.02, cz + 0.6, false)

	for w in building.walls:
		var openings: Array = w.openings.duplicate()
		openings.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.at < b.at)
		var pos: float = w.from
		var solid_from: float = w.from
		for o in openings:
			var o0: float = o.at - o.width / 2.0
			var o1: float = o.at + o.width / 2.0
			# Wand bis zur Öffnung
			_wall_piece(w, pos, o0, 0.0, h)
			# Brüstung und Sturz
			if o.bottom > 0.0:
				_wall_piece(w, o0, o1, 0.0, o.bottom)
			_wall_piece(w, o0, o1, o.top, h)
			if o.glass:
				_wall_box(w, o0, o1, o.bottom, o.top, "glass", 0.03)
				_wall_box(w, o0, o1, o.top - 0.04, o.top, "trim", 0.12)
			# Kollision: Durchgang offen, alles andere geschlossen
			if o.passable:
				if o0 > solid_from:
					_wall_collider(w, solid_from, o0, h)
				solid_from = o1
				if str(o.get("door", "none")) != "none":
					var d := Door.create(o, str(w.axis), float(w.fixed), float(building.doorHeight), kit)
					root.add_child(d)
					doors.append(d)
			pos = o1
		_wall_piece(w, pos, w.to, 0.0, h)
		if w.to > solid_from:
			_wall_collider(w, solid_from, w.to, h)

	# Decke (innen hell) und Flachdach mit Attika
	kit.box("ceiling", fp.minX, h - 0.02, fp.minZ, fp.maxX, h, fp.maxZ, false)
	kit.box("roof", fp.minX - 0.15, h, fp.minZ - 0.15, fp.maxX + 0.15, h + 0.3, fp.maxZ + 0.15)
	var p := 0.25
	kit.box("facade_company", fp.minX - 0.15, h + 0.3, fp.minZ - 0.15, fp.maxX + 0.15, h + 0.75, fp.minZ - 0.15 + p)
	kit.box("facade_company", fp.minX - 0.15, h + 0.3, fp.maxZ + 0.15 - p, fp.maxX + 0.15, h + 0.75, fp.maxZ + 0.15)
	kit.box("facade_company", fp.minX - 0.15, h + 0.3, fp.minZ - 0.15, fp.minX - 0.15 + p, h + 0.75, fp.maxZ + 0.15)
	kit.box("facade_company", fp.maxX + 0.15 - p, h + 0.3, fp.minZ - 0.15, fp.maxX + 0.15, h + 0.75, fp.maxZ + 0.15)
	_collider(fp.minX - 0.15, h, fp.minZ - 0.15, fp.maxX + 0.15, h + 0.3, fp.maxZ + 0.15)

	# Firmenschild über dem Eingang (Blick von Süden)
	var g: Dictionary = building.grounds
	var s: Dictionary = g.sign
	kit.box("sign", s.x - 1.9, s.y - 0.32, s.z - 0.06, s.x + 1.9, s.y + 0.32, s.z, false)
	_label(str(s.text), Vector3(s.x, s.y, s.z - 0.07), PI, 96, Color.WHITE, 150.0)
	# Vordach über dem Eingang
	var e: Dictionary = g.entrance
	kit.box("trim", e.x - 1.6, 2.55, -1.3, e.x + 1.6, 2.7, 0.0, false)
	_building_occluder()


## Türen nach dem Spielzustand auf-/abschließen (Liste angemieteter Ausbauflächen aus dem Kern)
func set_leased(ids: Array) -> void:
	for d in doors:
		if d.expansion != "":
			d.set_locked(not ids.has(d.expansion))


## Kartons zum Tragen (Werkstatt, Empfang, Parkplatz) – rein physisch, ohne Bezug zum Lager des Kerns
func _carriables() -> void:
	var spots := [
		["Karton (Ersatzteile)", Vector3(15.2, 0, 10.4), Vector3(0.5, 0.36, 0.4)],
		["Karton (Ersatzteile)", Vector3(16.0, 0, 10.4), Vector3(0.45, 0.3, 0.35)],
		["Karton (Monitor)", Vector3(22.6, 0, 15.4), Vector3(0.7, 0.5, 0.18)],
		["Karton (Lieferung)", Vector3(1.0, 0, 6.2), Vector3(0.5, 0.4, 0.4)],
		["Karton (Netzwerktechnik)", Vector3(7.8, 0, -0.9), Vector3(0.55, 0.35, 0.45)],
	]
	for sp in spots:
		var c := Carriable.make(sp[0], sp[2], Color("b58a58"))
		root.add_child(c)
		c.global_position = sp[1] + Vector3(0, (sp[2] as Vector3).y / 2.0 + 0.02, 0)
		carriables.append(c)


## ---------------------------------------------------------------- Außenbereich der Firma
func _build_grounds() -> void:
	var g: Dictionary = building.grounds
	var fc: Dictionary = g.forecourt
	kit.flat("paving", fc.minX, fc.minZ, fc.maxX, fc.maxZ, 0.025)
	var lot: Dictionary = g.lot
	kit.flat("road", lot.minX, lot.minZ, lot.maxX, lot.maxZ, 0.025)
	for x in g.lotLines:
		kit.flat("mark", x - 0.06, lot.minZ + 0.25, x + 0.06, lot.maxZ - 0.25, 0.03)
	var dw: Dictionary = g.driveway
	kit.flat("road", dw.minX, dw.minZ, dw.maxX, lot.minZ, 0.03)
	# Hecken: Darstellung in Vegetation (G6a), Kollision unverändert hier
	for hd in g.hedges:
		_collider(hd.minX, 0.0, hd.minZ, hd.maxX, 0.9, hd.maxZ)
	# Schild „P · Firmenfahrzeuge“ an der Einfahrt
	kit.box("metal", dw.minX - 0.6, 0.0, dw.minZ + 3.0, dw.minX - 0.5, 2.2, dw.minZ + 3.1)
	kit.box("sign", dw.minX - 1.1, 2.2, dw.minZ + 3.0, dw.minX, 2.75, dw.minZ + 3.08, false)
	_label("P  Firmenfahrzeuge", Vector3(dw.minX - 0.55, 2.47, dw.minZ + 2.98), PI, 36, Color.WHITE, 40.0)


## ---------------------------------------------------------------- Stadt
func _node(id: String) -> Dictionary:
	for n in city.nodes:
		if n.id == id:
			return n
	return {}


func _build_city() -> void:
	var w: float = city.roadWidth
	var sw: float = city.sidewalk
	var hw := w / 2.0
	var b: Dictionary = city.bounds
	var args := OS.get_cmdline_user_args()
	use_facades = not "--fassaden=alt" in args
	use_streetscape = not "--strassenraum=aus" in args
	street = Vegetation._load_json(Vegetation.STREETSCAPE_FILE)
	if use_facades:
		facades = FacadeKit.new()
		for sf in street.get("shopfronts", []):
			var id := str(sf.building)
			if not facades.shops_by_building.has(id):
				facades.shops_by_building[id] = []
			(facades.shops_by_building[id] as Array).append(sf)
	# Boden weit über die Stadt hinaus (der Dunst verdeckt den Rand)
	kit.flat("ground", b.minX - 1500.0, b.minZ - 1500.0, b.maxX + 1500.0, b.maxZ + 1500.0, 0.0)

	# Straßen, Gehwege, Bordsteine, Mittellinien
	for e in city.edges:
		var a := _node(e.a)
		var c := _node(e.b)
		if e.axis == "x":
			var x0: float = a.x + hw
			var x1: float = c.x - hw
			var z: float = a.z
			kit.flat("road", x0, z - hw, x1, z + hw, 0.02)
			kit.flat("walk", x0, z + hw, x1, z + hw + sw, 0.06)
			kit.flat("walk", x0, z - hw - sw, x1, z - hw, 0.06)
			kit.box("curb", x0, 0.0, z + hw - 0.08, x1, 0.1, z + hw + 0.08)
			kit.box("curb", x0, 0.0, z - hw - 0.08, x1, 0.1, z - hw + 0.08)
			var s := x0 + 6.0
			while s + 3.0 < x1 - 6.0:
				kit.flat("mark", s, z - 0.08, s + 3.0, z + 0.08, 0.025)
				s += 6.0
		else:
			var z0: float = a.z + hw
			var z1: float = c.z - hw
			var x: float = a.x
			kit.flat("road", x - hw, z0, x + hw, z1, 0.02)
			kit.flat("walk", x + hw, z0, x + hw + sw, z1, 0.06)
			kit.flat("walk", x - hw - sw, z0, x - hw, z1, 0.06)
			kit.box("curb", x + hw - 0.08, 0.0, z0, x + hw + 0.08, 0.1, z1)
			kit.box("curb", x - hw - 0.08, 0.0, z0, x - hw + 0.08, 0.1, z1)
			var s := z0 + 6.0
			while s + 3.0 < z1 - 6.0:
				kit.flat("mark", x - 0.08, s, x + 0.08, s + 3.0, 0.025)
				s += 6.0
	# Kreuzungen: Fahrbahnfläche, Gehwegecken, Zebrastreifen an jedem Arm
	for n in city.nodes:
		var x: float = n.x
		var z: float = n.z
		kit.flat("road", x - hw, z - hw, x + hw, z + hw, 0.02)
		for sx in [-1.0, 1.0]:
			for sz in [-1.0, 1.0]:
				var cx0: float = x + sx * hw
				var cz0: float = z + sz * hw
				kit.flat("walk", minf(cx0, cx0 + sx * sw), minf(cz0, cz0 + sz * sw), maxf(cx0, cx0 + sx * sw), maxf(cz0, cz0 + sz * sw), 0.06)
		for e in city.edges:
			if e.a != n.id and e.b != n.id:
				continue
			var dir := 1.0 if e.a == n.id else -1.0
			if e.axis == "x":
				var xs := x + dir * (hw + 0.6)
				var k := -hw + 0.5
				while k < hw - 0.4:
					kit.flat("mark", minf(xs, xs + dir * 2.6), z + k, maxf(xs, xs + dir * 2.6), z + k + 0.45, 0.026)
					k += 0.9
			else:
				var zs := z + dir * (hw + 0.6)
				var k := -hw + 0.5
				while k < hw - 0.4:
					kit.flat("mark", x + k, minf(zs, zs + dir * 2.6), x + k + 0.45, maxf(zs, zs + dir * 2.6), 0.026)
					k += 0.9

	for p in city.parkPaths:
		kit.flat("gravel", p.minX, p.minZ, p.maxX, p.maxZ, 0.02)

	for bd in city.buildings:
		_city_building(bd)
	for plot in city.plots:
		_customer_plot(plot)
	_street_lights()
	_street_signs()


func _style(bd: Dictionary, template := "") -> String:
	match str(bd.type):
		"haus", "mehrfamilienhaus":
			return "wohn"
		"geschaeftshaus":
			return "geschaeft"
		"buerohaus":
			return "buero"
		"halle":
			return "halle"
		"kunde":
			return {"buero": "buero", "laden": "geschaeft", "lager": "halle", "firmensitz": "buero"}.get(template, "buero")
	return "wohn"


func _city_building(bd: Dictionary, template := "") -> void:
	var r: Dictionary = bd.rect
	var h: float = bd.height
	var style := _style(bd, template)
	var key := "fac:%s:%d" % [style, int(bd.color)]
	var wall_key := key
	if facades and style != "halle":
		# G6: Wände als Bausatz-Geometrie (nah) bzw. Texturbox (fern) je Block; Giebelfelder in Putzfarbe
		var wall_col := _wall_color(style, int(bd.color))
		var blk := _block_of(Vector2((float(r.minX) + float(r.maxX)) / 2.0, (float(r.minZ) + float(r.maxZ)) / 2.0))
		var opts := {}
		if template != "":
			opts["entrance"] = _plot_entrance(str(bd.id))
		facades.add_building(bd, style, wall_col, blk[0], blk[1], key, opts)
		wall_key = "gablewall:" + wall_col.to_html(false)
		if not kit.materials.has(wall_key):
			kit.materials[wall_key] = _plaster(wall_col)
	else:
		if facades and template == "":
			var blk2 := _block_of(Vector2((float(r.minX) + float(r.maxX)) / 2.0, (float(r.minZ) + float(r.maxZ)) / 2.0))
			facades.add_hall(bd, blk2[0], blk2[1])
		kit.box(key, r.minX, 0.0, r.minZ, r.maxX, h, r.maxZ)
		# Sockel (Phase 10): dunklerer Streifen am Boden
		kit.box("curb", r.minX - 0.04, 0.0, r.minZ - 0.04, r.maxX + 0.04, 0.5, r.maxZ + 0.04)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(str(bd.id))
	var roof_h := minf(4.0, minf(r.maxX - r.minX, r.maxZ - r.minZ) * 0.45)
	if bd.gable:
		kit.gable("roof_tile", wall_key, r.minX, r.minZ, r.maxX, r.maxZ, h, roof_h)
		# Traufe und Schornstein
		kit.box("trim_light", r.minX - 0.12, h - 0.18, r.minZ - 0.12, r.maxX + 0.12, h, r.maxZ + 0.12)
		var cx: float = lerpf(float(r.minX), float(r.maxX), 0.3 + rng.randf() * 0.4)
		var cz: float = lerpf(float(r.minZ), float(r.maxZ), 0.35 + rng.randf() * 0.3)
		kit.box("curb", cx - 0.28, h, cz - 0.28, cx + 0.28, h + roof_h + 0.6, cz + 0.28)
	else:
		kit.box("roof", r.minX - 0.1, h, r.minZ - 0.1, r.maxX + 0.1, h + 0.35, r.maxZ + 0.1)
		# Gesims/Attika
		kit.box("trim_light", r.minX - 0.18, h + 0.35, r.minZ - 0.18, r.maxX + 0.18, h + 0.62, r.maxZ + 0.18)
		# Dachaufbauten: Lüftungsgeräte, Treppenhaus, bei Bürohäusern mehr Technik
		var n := 1 + rng.randi() % (4 if style == "buero" else 2)
		for i in n:
			var w := 1.2 + rng.randf() * 1.6
			var d := 0.9 + rng.randf() * 1.2
			var x: float = lerpf(float(r.minX) + 1.5, float(r.maxX) - 1.5 - w, rng.randf())
			var z: float = lerpf(float(r.minZ) + 1.5, float(r.maxZ) - 1.5 - d, rng.randf())
			kit.box("roof_unit", x, h + 0.35, z, x + w, h + 0.35 + 0.7 + rng.randf() * 0.9, z + d)
		if style != "halle" and (r.maxX - r.minX) > 8.0:
			var sx: float = float(r.minX) + 2.0
			var sz: float = float(r.minZ) + 2.0
			kit.box("curb", sx, h + 0.35, sz, sx + 2.6, h + 2.9, sz + 2.2)
	_collider(r.minX, 0.0, r.minZ, r.maxX, h, r.maxZ)
	# Verdecker für Occlusion Culling (ganzes Gebäude)
	var occ := OccluderInstance3D.new()
	var box_occ := BoxOccluder3D.new()
	box_occ.size = Vector3(float(r.maxX) - float(r.minX) - 0.2, h, float(r.maxZ) - float(r.minZ) - 0.2)
	occ.occluder = box_occ
	occ.position = Vector3((float(r.minX) + float(r.maxX)) / 2.0, h / 2.0, (float(r.minZ) + float(r.maxZ)) / 2.0)
	root.add_child(occ)
	occluders.append(occ)
	stats.occluders += 1


func _customer_plot(p: Dictionary) -> void:
	var r: Dictionary = p.rect
	var yard := "road" if p.template == "lager" else "paving"
	kit.flat(yard, r.minX, r.minZ, r.maxX, r.maxZ, 0.022)
	for s in p.parking:
		# Stellplatz 2,6 × 5 m, Fahrzeugfront zum Gebäude
		var along_x: bool = absf(float(s.dirX)) > 0.5
		var hx := 2.5 if along_x else 1.3
		var hz := 1.3 if along_x else 2.5
		for side in [-1.0, 1.0]:
			if along_x:
				kit.flat("mark", s.x - hx, s.z + side * hz - 0.05, s.x + hx, s.z + side * hz + 0.05, 0.028)
			else:
				kit.flat("mark", s.x + side * hx - 0.05, s.z - hz, s.x + side * hx + 0.05, s.z + hz, 0.028)
	_city_building(p.building, str(p.template))
	# Vordach über dem Eingang
	var e: Dictionary = p.entrance
	var dir := Vector2(float(p.parking[0].dirX), float(p.parking[0].dirZ))
	var c := Vector3(e.x, 2.8, e.z) - Vector3(dir.x, 0, dir.y) * 0.8
	if absf(dir.x) > 0.5:
		kit.box("trim", c.x - 0.8, 2.7, c.z - 1.5, c.x + 0.8, 2.85, c.z + 1.5, false)
	else:
		kit.box("trim", c.x - 1.5, 2.7, c.z - 0.8, c.x + 1.5, 2.85, c.z + 0.8, false)
	# Schild mit Firmenname und Adresse an der Straße
	var sg: Dictionary = p.sign
	var rot: float = sg.rotY
	var basis := Basis(Vector3.UP, rot)
	var center := Vector3(sg.x, 0, sg.z)
	var post_a := center + basis * Vector3(-1.1, 0, 0)
	var post_b := center + basis * Vector3(1.1, 0, 0)
	for pp in [post_a, post_b]:
		kit.box("metal", pp.x - 0.05, 0.0, pp.z - 0.05, pp.x + 0.05, 1.6, pp.z + 0.05)
	var hx2 := 1.25 if absf(basis.x.x) > 0.5 else 0.05
	var hz2 := 0.05 if absf(basis.x.x) > 0.5 else 1.25
	kit.box("sign", sg.x - hx2, 1.6, sg.z - hz2, sg.x + hx2, 2.5, sg.z + hz2, false)
	# Schild zeigt zur Straße: Blickrichtung des Schilds = von der Straße aus lesbar
	var to_street := -Vector3(dir.x, 0, dir.y)
	var lpos := Vector3(sg.x, 2.05, sg.z) + to_street * 0.07
	var l := _label("%s\n%s %d" % [p.name, p.street, int(p.number)], lpos, atan2(to_street.x, to_street.z), 30, Color.WHITE, 60.0)
	l.width = 480
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART


func _multimesh(mesh: Mesh, transforms: Array[Transform3D], mat: Material, shadows := true) -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = mesh
	mm.instance_count = transforms.size()
	for i in transforms.size():
		mm.set_instance_transform(i, transforms[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(mmi)
	far_nodes.append(mmi)
	stats.meshes += 1
	stats.multimesh_instances += transforms.size()


func _street_lights() -> void:
	var pole := CylinderMesh.new()
	pole.top_radius = 0.06
	pole.bottom_radius = 0.1
	pole.height = 6.0
	pole.radial_segments = 6
	var arm := BoxMesh.new()
	arm.size = Vector3(0.08, 0.08, 1.4)
	var head := BoxMesh.new()
	head.size = Vector3(0.35, 0.12, 0.6)
	var pt: Array[Transform3D] = []
	var at: Array[Transform3D] = []
	var ht: Array[Transform3D] = []
	for l in city.streetLights:
		var dir := Vector3(l.dirX, 0, l.dirZ)
		var basis := Basis.looking_at(dir, Vector3.UP)
		pt.append(Transform3D(Basis(), Vector3(l.x, 3.0, l.z)))
		at.append(Transform3D(basis, Vector3(l.x, 5.95, l.z) + dir * 0.7))
		ht.append(Transform3D(basis, Vector3(l.x, 5.88, l.z) + dir * 1.35))
		lamp_heads.append(Vector3(l.x, 5.88, l.z) + dir * 1.35)
		_collider(l.x - 0.12, 0.0, l.z - 0.12, l.x + 0.12, 3.0, l.z + 0.12)
	_multimesh(pole, pt, kit.material("metal"))
	_multimesh(arm, at, kit.material("metal"))
	_multimesh(head, ht, kit.material("streetlamp"), false)


## Sichtweite (Grafikeinstellung): Laternen und Schilder in der Ferne ausblenden (Bäume: Vegetation.apply_quality)
func set_view_distance(d: float) -> void:
	# G6: Fassaden – Geometrie nah, Texturbox fern (je Block, Abstand zur Blockmitte)
	var near := clampf(d * 0.2, 110.0, 220.0)
	for n in facade_nodes.near:
		var g := n as GeometryInstance3D
		g.visibility_range_end = near
		g.visibility_range_end_margin = 10.0
		g.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
	for n in facade_nodes.far:
		var g := n as GeometryInstance3D
		g.visibility_range_begin = near
		g.visibility_range_begin_margin = 10.0
		g.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
	if streetscape:
		streetscape.set_view_distance(d)
	for n in far_nodes:
		if is_instance_valid(n):
			n.visibility_range_end = d * 0.85
			n.visibility_range_end_margin = 20.0
			n.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF


func _street_signs() -> void:
	for s in city.streetSigns:
		var x: float = s.x
		var z: float = s.z
		kit.box("metal", x - 0.04, 0.0, z - 0.04, x + 0.04, 2.9, z + 0.04)
		# zwei Schilder: Nord-Süd-Straße (Blick entlang Z) und Ost-West-Straße (Blick entlang X)
		kit.box("sign", x - 0.03, 2.55, z - 0.7, x + 0.03, 2.85, z + 0.05, false)
		kit.box("sign", x - 0.05, 2.15, z - 0.03, x + 0.7, 2.45, z + 0.03, false)
		_label(str(s.names[0]), Vector3(x + 0.04, 2.7, z - 0.33), PI / 2.0, 22, Color.WHITE, 45.0)
		_label(str(s.names[0]), Vector3(x - 0.04, 2.7, z - 0.33), -PI / 2.0, 22, Color.WHITE, 45.0)
		_label(str(s.names[1]), Vector3(x + 0.33, 2.3, z + 0.04), 0.0, 22, Color.WHITE, 45.0)
		_label(str(s.names[1]), Vector3(x + 0.33, 2.3, z - 0.04), PI, 22, Color.WHITE, 45.0)
		_collider(x - 0.06, 0.0, z - 0.06, x + 0.06, 2.9, z + 0.06)


## ---------------------------------------------------------------- G6: Fassaden
## Wandfarbe wie die Fassadentextur (WorldKit.FACADE_COLORS; Bürohäuser kühler)
func _wall_color(style: String, color: int) -> Color:
	var c: Color = WorldKit.FACADE_COLORS[color % WorldKit.FACADE_COLORS.size()]
	return c.lerp(Color("b8c4cf"), 0.6) if style == "buero" else c


## Block, in dem ein Punkt liegt: [Schlüssel, Mittelpunkt]
func _block_of(p: Vector2) -> Array:
	for bl in city.blocks:
		var r: Dictionary = bl.rect
		if p.x >= float(r.minX) and p.x <= float(r.maxX) and p.y >= float(r.minZ) and p.y <= float(r.maxZ):
			return [str(bl.id), Vector3((float(r.minX) + float(r.maxX)) / 2.0, 0.0, (float(r.minZ) + float(r.maxZ)) / 2.0)]
	var k := Vector2i(int(floor(p.x / 120.0)), int(floor(p.y / 120.0)))
	return ["aussen_%d_%d" % [k.x, k.y], Vector3((k.x + 0.5) * 120.0, 0.0, (k.y + 0.5) * 120.0)]


func _plot_entrance(building_id: String) -> Vector2:
	for p in city.plots:
		if str(p.building.id) == building_id:
			return Vector2(float(p.entrance.x), float(p.entrance.z))
	return Vector2(INF, INF)


static var _plaster_cache := {}


## Außenputz (Fototextur, Relief) in Wandfarbe – mit oder ohne Vertexfarben
static func _plaster(tint: Color, vertex_colors := false) -> StandardMaterial3D:
	var key := tint.to_html(false) + ("v" if vertex_colors else "")
	if _plaster_cache.has(key):
		return _plaster_cache[key]
	var m := StandardMaterial3D.new()
	if not MaterialLibrary.apply(m, "facade_company", tint):
		m.albedo_color = tint
		m.roughness = 0.9
	if vertex_colors:
		m.albedo_color = Color.WHITE
		m.vertex_color_use_as_albedo = true
	_plaster_cache[key] = m
	return m


func _facade_materials() -> Dictionary:
	var trim := StandardMaterial3D.new()
	trim.vertex_color_use_as_albedo = true
	trim.roughness = 0.5
	var metal := StandardMaterial3D.new()
	metal.vertex_color_use_as_albedo = true
	metal.metallic = 0.55
	metal.roughness = 0.38
	var stone := StandardMaterial3D.new()
	if not MaterialLibrary.apply(stone, "curb"):
		stone.roughness = 0.85
	stone.albedo_color = Color.WHITE
	stone.vertex_color_use_as_albedo = true
	var glass_plain := StandardMaterial3D.new()
	glass_plain.vertex_color_use_as_albedo = true
	glass_plain.roughness = 0.06
	glass_plain.metallic = 0.3
	var awning := StandardMaterial3D.new()
	awning.vertex_color_use_as_albedo = true
	awning.roughness = 0.85
	awning.cull_mode = BaseMaterial3D.CULL_DISABLED
	var interior: Shader = load("res://scripts/city/interior.gdshader")
	var glass := func(mode: int) -> ShaderMaterial:
		var m := ShaderMaterial.new()
		m.shader = interior
		m.set_shader_parameter("mode", mode)
		m.set_shader_parameter("room_depth", 4.0 if mode == 0 else 6.0)
		return m
	return {
		"wall": _plaster(Color.WHITE, true), "trim": trim, "metal": metal, "stone": stone,
		"glass_home": glass.call(0), "glass_office": glass.call(2), "glass_shop": glass.call(1),
		"glass_plain": glass_plain, "awning": awning,
	}


## ---------------------------------------------------------------- Abfragen für HUD und Tests
func room_at(x: float, z: float) -> String:
	for r in building.rooms:
		if x >= r.minX and x <= r.maxX and z >= r.minZ and z <= r.maxZ:
			return str(r.name)
	return ""


## Raum-ID (reception, office, workshop, netlab, serverroom …) – wie im Hauptspiel für trackVisit
func room_id_at(x: float, z: float) -> String:
	for r in building.rooms:
		if x >= r.minX and x <= r.maxX and z >= r.minZ and z <= r.maxZ:
			return str(r.get("id", ""))
	return ""


func street_near(x: float, z: float) -> String:
	var best := ""
	var best_d := 12.0
	for s in city.streetsX:
		var d := absf(x - float(s.x))
		if d < best_d:
			best_d = d
			best = str(s.name)
	for s in city.streetsZ:
		var d := absf(z - float(s.z))
		if d < best_d:
			best_d = d
			best = str(s.name)
	return best
