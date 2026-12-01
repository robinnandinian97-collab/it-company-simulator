class_name Annex
extends Node3D
## G4b · Anbau-Ausstattung nach Spielstand (Port von buildAnnex, src/world/rooms/annex.ts).
## Bausteine aus dem Hauptspiel (DEV-Befehl `export-anbau` → assets/models/anbau.glb, data/anbau.json):
##  - Grundausstattung je Raum (sichtbar und beleuchtet, sobald angemietet), Empfangslounge (mit Kollision),
##  - Tür- und Mietschilder („Frei · im Firmenmenü anmieten“ verschwindet mit der Anmietung),
##  - Stellplätze: Markierung, solange frei; aufgestellte Einrichtung mit Kollision,
##  - Lieferkisten gekaufter Einrichtung (tragen, auf passendem Stellplatz mit E aufstellen → Kern
##    `company/expansion.installFurniture`; abgestellte Kisten merkt sich der Kern über `core.placeCrate`),
##  - Montageplatz 2 auf der Werkbank der Werkstatt-Erweiterung.
## Fehlt der Export, bleibt die vereinfachte Anbau-Möblierung (interior.gd).

const MODEL := "res://assets/models/anbau.glb"
const META := "res://data/anbau.json"
const COLLIDER_H := 2.0

var ok := false
var meta: Dictionary
var world: Node
var rooms := {}                ## Raum → Node3D (zusammengefasst)
var lights := {}               ## Raum → Array[OmniLight3D]
var lounge: Node3D
var lounge_shapes: Array[CollisionShape3D] = []
var rent := {}                 ## "annex"/"server-ext"/… → Array[Node3D] (Mietschilder)
var slots := {}                ## Stellplatz-ID → {def, marker, fur, shape, ip, installed}
var crates := {}               ## Einrichtung (fur-N) → Carriable
var station: Node3D
var station_ip: InteractPoint
var leased: Array = []
var stats := {"meshes": 0, "lights": 0, "colliders": 0, "slots": 0}
var _merger := CompanyInterior.new()
var _crate_tpl := {}           ## Typ → Node3D (Vorlage)
var _key := ""


static func available() -> bool:
	return ResourceLoader.exists(MODEL) and FileAccess.file_exists(META)


func setup(w: Node, body: StaticBody3D) -> void:
	world = w
	name = "Anbau"
	meta = JSON.parse_string(FileAccess.get_file_as_string(META))
	var scene := (load(MODEL) as PackedScene).instantiate() as Node3D
	add_child(scene)
	# Wurzelknoten „Anbau“ des Exports enthält die Bausteine
	var top: Node = scene.get_node_or_null("Anbau")
	if top == null:
		top = scene
	for n: Node in top.get_children():
		var nm := str(n.name)
		if nm.begins_with("room-"):
			rooms[nm.substr(5)] = _merged(n as Node3D, nm)
		elif nm == "lounge":
			lounge = _merged(n as Node3D, nm)
		elif nm == "schilder":
			# Mietschilder einzeln (umschaltbar), übrige Schilder zusammengefasst
			for c: Node in n.get_children():
				var cn := str(c.name)
				if cn.begins_with("rent-"):
					var key := cn.substr(5).replace("-flur", "")
					var keep := _merged(c as Node3D, cn)
					(rent.get_or_add(key, []) as Array).append(keep)
					n.remove_child(c)
					c.free()
			_merged(n as Node3D, "schilder")
		elif nm.begins_with("crate-"):
			var tpl := Node3D.new()
			for c: Node in n.get_children():
				c.owner = null
				n.remove_child(c)
				tpl.add_child(c)
			_crate_tpl[nm.substr(6)] = tpl
		elif nm == "montage2":
			station = _merged(n as Node3D, nm)
	# Stellplätze: Markierung und Einrichtung aus dem Modell, Kollision und Bedienpunkt
	for sd: Dictionary in meta.slots:
		var node := str(sd.node)
		var marker := top.get_node_or_null("marker-%s" % node) as Node3D
		var fur := top.get_node_or_null("fur-%s" % node) as Node3D
		var s := {"def": sd, "installed": false}
		s.marker = _merged(marker, "marker-%s" % node) if marker else null
		s.fur = _merged(fur, "fur-%s" % node) if fur else null
		if s.fur:
			(s.fur as Node3D).visible = false
		s.shape = _box(body, float(sd.x) - float(sd.w) / 2.0, float(sd.x) + float(sd.w) / 2.0, float(sd.z) - float(sd.d) / 2.0, float(sd.z) + float(sd.d) / 2.0)
		(s.shape as CollisionShape3D).disabled = true
		var ip := InteractPoint.new()
		ip.name = "Stellplatz_%s" % node
		ip.position = Vector3(float(sd.x), 0.5, float(sd.z))
		ip.reach = 2.6
		var sid := str(sd.id)
		ip.prompt_cb = func() -> String: return _slot_prompt(sid)
		ip.act_cb = func() -> void: _slot_act(sid)
		ip.add_to_group("interactable")
		add_child(ip)
		s.ip = ip
		slots[sid] = s
		stats.slots += 1
	scene.queue_free()
	remove_child(scene)
	# Lichter je Raum (Umrechnung wie die Raumlichter des Stammgebäudes, G4)
	for l: Dictionary in meta.lights:
		var o := OmniLight3D.new()
		o.position = Vector3(float(l.x), float(l.y), float(l.z))
		o.light_color = Color(str(l.color))
		o.light_energy = float(l.intensity) * CompanyInterior.LIGHT_SCALE
		o.omni_range = float(l.distance)
		o.omni_attenuation = float(l.decay)
		o.shadow_enabled = false
		o.distance_fade_enabled = true
		o.distance_fade_begin = 30.0
		o.distance_fade_length = 5.0
		o.visible = false
		add_child(o)
		(lights.get_or_add(str(l.room), []) as Array).append(o)
		stats.lights += 1
	for k: Dictionary in meta.colliders:
		var cs := _box(body, float(k.minX), float(k.maxX), float(k.minZ), float(k.maxZ))
		if str(k.tag) == "lounge":
			cs.disabled = true
			lounge_shapes.append(cs)
	# Montageplatz 2 (Oberfläche PC-Montage folgt mit G5)
	if station:
		station.visible = false
		station_ip = InteractPoint.new()
		station_ip.name = "Montageplatz2"
		station_ip.position = Vector3(float(meta.bench2.x), float(meta.bench2.y) + 0.1, float(meta.bench2.z))
		station_ip.reach = 1.8
		station_ip.prompt_cb = func() -> String: return "Neuen PC zusammenbauen (Montageplatz 2)" if station.visible else ""
		station_ip.act_cb = func() -> void: _toast("Montageplatz 2", "Die PC-Montage öffnet sich in Godot mit den Computer-Oberflächen (G5).", "info")
		station_ip.add_to_group("interactable")
		add_child(station_ip)
	ok = true
	apply({})


func _box(body: StaticBody3D, x0: float, x1: float, z0: float, z1: float) -> CollisionShape3D:
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(x1 - x0, COLLIDER_H, z1 - z0)
	cs.shape = bs
	cs.position = Vector3((x0 + x1) / 2.0, COLLIDER_H / 2.0, (z0 + z1) / 2.0)
	body.add_child(cs)
	stats.colliders += 1
	return cs


## Teilbaum je Material zusammenfassen (wie das Stammgebäude) → ein Knoten unter dem Anbau
func _merged(src: Node3D, nm: String) -> Node3D:
	var out := Node3D.new()
	out.name = nm
	add_child(out)
	var before: int = _merger.stats.meshes
	_merger._merge(src, out)
	stats.meshes += int(_merger.stats.meshes) - before
	return out


# ------------------------------------------------------------------ Spielstand

func has_room(id: String) -> bool:
	return leased.has(id)


## Spielstand übernehmen: expansion.rooms/furniture, items (Lage der Kisten)
func apply(state: Dictionary) -> void:
	if not ok:
		return
	var ex: Dictionary = state.get("expansion", {}) if state.get("expansion") is Dictionary else {}
	var furn: Array = ex.get("furniture", []) if ex.get("furniture") is Array else []
	var key := JSON.stringify([ex.get("rooms", []), furn.map(func(f: Dictionary) -> String: return "%s%s" % [f.id, f.get("slot")])])
	if key == _key:
		return
	_key = key
	leased = ex.get("rooms", []) if ex.get("rooms") is Array else []
	var annex := has_room("annex")
	for id in rooms:
		(rooms[id] as Node3D).visible = has_room(id)
	for id in lights:
		for o: OmniLight3D in lights[id]:
			o.visible = has_room(id)
	if lounge:
		lounge.visible = has_room("lounge")
	for cs in lounge_shapes:
		cs.disabled = not has_room("lounge")
	for id in rent:
		var show: bool = not has_room(id) and (id == "annex" or id == "server-ext" or id == "workshop-ext" or annex)
		for n: Node3D in rent[id]:
			n.visible = show
	var taken := {}
	for f: Dictionary in furn:
		if f.get("slot") != null:
			taken[str(f.slot)] = f
	for sid in slots:
		var s: Dictionary = slots[sid]
		var room := str(s.def.room)
		var has := taken.has(sid)
		s.installed = has
		if s.marker:
			(s.marker as Node3D).visible = has_room(room) and not has
		if s.fur:
			(s.fur as Node3D).visible = has
		(s.shape as CollisionShape3D).disabled = not has
		(s.ip as InteractPoint).visible = has_room(room) and not has
	if station:
		var bench := slots.values().filter(func(s: Dictionary) -> bool: return s.def.type == "bench")
		station.visible = not bench.is_empty() and bool(bench[0].installed)
	_sync_crates(furn, state.get("items", {}) if state.get("items") is Dictionary else {})


func _sync_crates(furn: Array, items: Dictionary) -> void:
	var wanted := {}
	for f: Dictionary in furn:
		if f.get("slot") == null:
			wanted[str(f.id)] = f
	for id in crates.keys():
		if not wanted.has(id):
			var c: Carriable = crates[id]
			if world and world.get("player") and world.player.carried == c:
				world.player.carried = null
			c.get_parent().remove_child(c)
			c.queue_free()
			crates.erase(id)
	for id in wanted:
		if crates.has(id):
			continue
		var f: Dictionary = wanted[id]
		var c := _make_crate(str(f.type))
		c.name = "Kiste_%s" % id
		c.set_meta("furniture_id", id)
		c.set_meta("furniture_type", str(f.type))
		add_child(c)
		var loc: Dictionary = items.get(id, {}) if items.get(id) is Dictionary else {}
		var spots: Array = meta.crateSpots
		var sp: Array = spots[clampi(int(f.get("spot", 0)), 0, spots.size() - 1)]
		if str(loc.get("loc", "")) == "world":
			c.global_position = Vector3(float(loc.x), c.half_height + 0.02, float(loc.z))
			c.rotation.y = float(loc.get("ry", 0.0))
		else:
			c.global_position = Vector3(float(sp[0]), c.half_height + 0.02, float(sp[1]))
		c.freeze = true    # steht ruhig im Flur (keine Physik nötig), beim Tragen/Abstellen wie ein Karton
		crates[id] = c


func _make_crate(type: String) -> Carriable:
	var c := Carriable.new()
	c.label = "Kiste: %s" % str(meta.furniture.get(type, {}).get("name", type))
	c.half_height = 0.275
	c.mass = 12.0
	var shape := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(0.8, 0.55, 0.6)
	shape.shape = bs
	c.add_child(shape)
	var tpl: Node3D = _crate_tpl.get(type)
	if tpl:
		var vis := tpl.duplicate() as Node3D
		vis.position.y = -0.275
		c.add_child(vis)
	c.add_to_group("interactable")
	return c


## Kiste, die gerade getragen wird (oder null)
func held_crate() -> Carriable:
	if world == null or world.get("player") == null:
		return null
	var c: Variant = world.player.carried
	if c is Carriable and (c as Carriable).has_meta("furniture_id"):
		return c
	return null


## Abgestellte Kiste beim Kern merken (Spielstand wie im Hauptspiel: items[id] = world)
func crate_dropped(c: Carriable) -> void:
	if not c.has_meta("furniture_id") or world == null:
		return
	c.freeze = true
	var p := c.global_position
	world.core_call("core.placeCrate", [str(c.get_meta("furniture_id")), p.x, 0.0, p.z, c.rotation.y])


# ------------------------------------------------------------------ Stellplätze

func _slot_prompt(sid: String) -> String:
	var s: Dictionary = slots[sid]
	var c := held_crate()
	var fname := str(meta.furniture.get(str(s.def.type), {}).get("name", ""))
	if c:
		var t := str(c.get_meta("furniture_type"))
		return "%s hier aufstellen" % fname if t == str(s.def.type) else "Passt nicht hierher (%s)" % str(meta.furniture.get(t, {}).get("name", t))
	return "Stellplatz · %s – frei für: %s" % [s.def.roomName, fname]


func _slot_act(sid: String) -> void:
	var s: Dictionary = slots[sid]
	var c := held_crate()
	if c:
		var r: Dictionary = await world.core_call("company/expansion.installFurniture", [str(c.get_meta("furniture_id")), sid])
		var err: Variant = r.get("value") if r.get("ok", false) else r.get("error", "Fehler")
		if err != null and str(err) != "":
			_toast("Nicht möglich", str(err), "warning")
			return
		# Kiste verschwindet mit dem nächsten Spielstand; schon jetzt aus der Hand nehmen
		world.player.carried = null
		c.visible = false
		var st: Dictionary = CoreClient.state
		if not CoreClient.online:
			# ohne Kern (Tests): Spielstand lokal nachführen
			for f: Dictionary in st.get("expansion", {}).get("furniture", []):
				if str(f.id) == str(c.get_meta("furniture_id")):
					f.slot = sid
		_key = ""
		apply(st)
		return
	var fname := str(meta.furniture.get(str(s.def.type), {}).get("name", ""))
	if world.get("break_in") and world.break_in.panel:
		world.break_in.panel.open("Stellplatz: %s" % fname, str(s.def.roomName), [
			{"heading": "So geht es", "text": "Kaufe die Einrichtung im Firmenmenü (Firmenentwicklung → Gebäudeausbau). Sie wird als Kiste in den Flur des Anbaus geliefert. Trage die Kiste hierher und stelle sie mit E auf."},
			{"heading": "Nutzen", "text": str(s.def.effect)},
		], [])


func _toast(title: String, text: String, kind: String) -> void:
	if world and world.has_method("_on_core_event"):
		world._on_core_event("notify", {"kind": kind, "title": title, "text": text})
