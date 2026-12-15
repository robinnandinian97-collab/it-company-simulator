class_name Keller
extends Node3D
## Geheimer Keller (G9c) – Port von buildBasement (src/world/rooms/basement.ts):
##  - Rohbau, Treppe mit Schacht, Rechnerplatz, Serverrack, Arbeitsbank, Tresor, Lagerbereich, Kisten: glTF aus dem
##    Hauptspiel (DEV-Befehl `export-keller`, src/dev/exportKeller.ts) – godot/assets/models/keller.glb + keller.json,
##  - liegt in Godot unter der Welt (y = KELLER_Y; im Hauptspiel eine eigene Fläche auf Bodenhöhe), Kellertür im Flur
##    und Treppe versetzen die Spielfigur wie im Hauptspiel,
##  - Laufzeit-Teile nach dem Spielstand (Kern: core.keller) aus den exportierten Vorlagen, gleiche Anordnung wie `sync`:
##    Monitore je Ausbaustufe (untere Reihe, obere Reihe am Monitorarm), Rechner, Sicherheitseinschübe im Rack,
##    Zubehör der Arbeitsbank, Regale je Lagerstufe mit Bestand (Kartons/Geräte, gestohlen = rote LED), Gegenstand auf
##    der Arbeitsbank, Pakete an den Ablageplätzen (E = auspacken), Türschilder, Siegel, Alarmleuchte.
##  - Rechner, Wallet, Tresor, Arbeitsbank, Lager und Rack öffnen die Keller-Oberfläche (folgt mit G5b–e).

const MODEL := "res://assets/models/keller.glb"
const META := "res://data/keller.json"
const KELLER_Y := -20.0
const LIGHT_SCALE := 0.11
const H := 2.9
const SCREENS_LOW := ["code", "lock", "globe", "stats"]
const SCREENS_HIGH := ["map", "code"]
const SHELF_X := [45.9, 47.35, 48.8]

signal message(title: String, text: String)
signal open_ui(tab: String)

var ok := false
var meta: Dictionary
var state: Dictionary = {}
var core_call: Callable
var player: Node3D
var shell: Node3D
var door: Node3D
var parts := {}
var slots := {}                    ## Einbauplatz → Node3D (Welt-Lage wie im Hauptspiel)
var parcels := {}                  ## Paket-ID → Node3D
var stats := {"meshes": 0, "lights": 0, "colliders": 0, "points": 0}
var _key := ""
var _beacon_mat: StandardMaterial3D
var _neon: OmniLight3D
var _t := 0.0


static func available() -> bool:
	return ResourceLoader.exists(MODEL) and FileAccess.file_exists(META)


func setup(body: StaticBody3D, player_node: Node3D) -> void:
	name = "Keller"
	player = player_node
	if not available():
		push_warning("[Keller] Modell fehlt (DEV-Befehl export-keller im Hauptspiel)")
		return
	meta = Vegetation._load_json(META)
	var scene := (load(MODEL) as PackedScene).instantiate()
	var root := scene.get_child(0)
	shell = root.get_node("Keller") as Node3D
	door = root.get_node("Kellertuer") as Node3D
	var teile := root.get_node("Teile")
	for n in [shell, door]:
		root.remove_child(n)
	shell.position.y = KELLER_Y
	add_child(shell)
	add_child(door)
	for c in teile.get_children():
		parts[str(c.name)] = c
	for c in shell.find_children("*", "MeshInstance3D", true, false):
		stats.meshes += 1
	# Einbauplätze (Welt-Lage; Keller-Plätze um KELLER_Y versetzt)
	for k: String in meta.get("slots", {}):
		var sd: Dictionary = meta.slots[k]
		var b: Array = sd.basis
		var n := Node3D.new()
		n.name = "Platz_" + k
		n.transform = Transform3D(Basis(Vector3(b[0], b[1], b[2]), Vector3(b[3], b[4], b[5]), Vector3(b[6], b[7], b[8])), Vector3(sd.x, float(sd.y) + (0.0 if k.begins_with("door_") else KELLER_Y), sd.z))
		add_child(n)
		slots[k] = n
	# Lichter (Treppenschacht warm, Neon violett, LED-Leiste der Arbeitsbank)
	for l in meta.get("lights", []):
		var o := OmniLight3D.new()
		o.position = Vector3(l.x, float(l.y) + KELLER_Y, l.z)
		o.light_color = Color(str(l.color))
		o.light_energy = float(l.intensity) * LIGHT_SCALE
		o.omni_range = float(l.distance)
		o.omni_attenuation = float(l.decay)
		o.shadow_enabled = false
		add_child(o)
		if str(l.color).begins_with("#a45cff"):
			_neon = o
		stats.lights += 1
	# Kollision: Boden, Decke, Außenwände, Einrichtung
	var c: Dictionary = meta.cellar
	_box(body, Vector3(c.minX - 0.2, KELLER_Y - 0.3, c.minZ - 0.2), Vector3(c.maxX + 0.2, KELLER_Y, c.maxZ + 0.2))
	_box(body, Vector3(c.minX - 0.3, KELLER_Y, c.minZ - 0.3), Vector3(c.minX, KELLER_Y + H, c.maxZ + 0.3))
	_box(body, Vector3(c.maxX, KELLER_Y, c.minZ - 0.3), Vector3(c.maxX + 0.3, KELLER_Y + H, c.maxZ + 0.3))
	_box(body, Vector3(c.minX, KELLER_Y, c.minZ - 0.3), Vector3(c.maxX, KELLER_Y + H, c.minZ))
	_box(body, Vector3(c.minX, KELLER_Y, c.maxZ), Vector3(c.maxX, KELLER_Y + H, c.maxZ + 0.3))
	for k in meta.get("colliders", []):
		_box(body, Vector3(k.minX, KELLER_Y, k.minZ), Vector3(k.maxX, KELLER_Y + 1.6, k.maxZ))
	# Bedienpunkte
	var prompts := {
		"cellar-door": _door_prompt, "cellar-stairs": func() -> String: return "Treppe hinaufgehen (Flur)",
		"ug-computer": func() -> String: return "Kellerrechner – Schattenmarkt öffnen",
		"ug-wallet": func() -> String: return "Hardware-Wallet (fiktiv) – Wallet öffnen",
		"ug-router": func() -> String: return "Serverrack & Kellernetz – Netzwerkstatus",
		"ug-bench": func() -> String: return "Elektronische Arbeitsbank benutzen",
		"ug-safe": func() -> String: return "Tresor öffnen (Wallet & Protokoll)",
		"ug-storage": func() -> String: return "Kellerlager (%d/%d) – Lagerbestand ansehen" % [(state.get("stock", []) as Array).size(), int(state.get("capacity", 10))],
	}
	var tabs := {"ug-computer": "market", "ug-wallet": "wallet", "ug-router": "router", "ug-bench": "bench", "ug-safe": "wallet", "ug-storage": "storage"}
	for it in meta.get("interactables", []):
		var id := str(it.id)
		var ip := InteractPoint.new()
		ip.name = "Bedienung_" + id
		ip.position = Vector3(it.x, float(it.y) + (0.0 if id == "cellar-door" else KELLER_Y), it.z)
		ip.reach = float(it.range) + 0.4
		ip.prompt_cb = prompts.get(id, func() -> String: return id)
		if id == "cellar-door":
			ip.act_cb = _door_act
		elif id == "cellar-stairs":
			ip.act_cb = func() -> void: go_up()
		else:
			var tab: String = tabs.get(id, "market")
			ip.act_cb = func() -> void: open_ui.emit(tab)
		ip.add_to_group("interactable")
		add_child(ip)
		stats.points += 1
	_beacon_mat = StandardMaterial3D.new()
	_beacon_mat.albedo_color = Color(0.25, 0, 0)
	_beacon_mat.emission_enabled = true
	_beacon_mat.emission = Color(1, 0.12, 0.12)
	_beacon_mat.emission_energy_multiplier = 0.0
	ok = true
	apply_state({})


func _box(body: StaticBody3D, a: Vector3, b: Vector3) -> void:
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = (b - a).abs()
	cs.shape = bs
	cs.position = (a + b) / 2.0
	body.add_child(cs)
	stats.colliders += 1


# ------------------------------------------------------------------ Zugang
func _door_prompt() -> String:
	if not state.get("owned", false):
		return "Abstellraum – verschlossen" + (" · Keller im Firmenmenü kaufbar" if state.get("buyable", false) else "")
	if state.get("closed", false):
		return "Kellertür – versiegelt bis Tag %d" % int(state.get("closedUntil", 0))
	return "Kellertreppe hinuntergehen"


func _door_act() -> void:
	if not state.get("owned", false):
		if state.get("buyable", false):
			message.emit("Abstellraum", "Hinter der Tür liegt ein ungenutzter Kellerraum. Kaufen: Firmenmenü → Firmenentwicklung (%s)." % CoreClient.format_money(float(state.get("price", 60000))))
		else:
			message.emit("Abstellraum", "Verschlossen.")
			Sfx.play("beepDeny")
		return
	if state.get("closed", false):
		Sfx.play("beepDeny")
		message.emit("Versiegelt", "Der Keller ist bis einschließlich Tag %d versiegelt." % int(state.get("closedUntil", 0)))
		return
	go_down()


func go_down() -> void:
	Sfx.play("door")
	var e: Dictionary = meta.entry
	player.call("place", float(e.x), float(e.z), float(e.yaw), KELLER_Y + 0.05)


func go_up() -> void:
	Sfx.play("door")
	var e: Dictionary = meta.exit
	player.call("place", float(e.x), float(e.z), float(e.yaw))


func inside(p: Vector3) -> bool:
	var c: Dictionary = meta.get("cellar", {})
	return p.y < KELLER_Y + 4.0 and p.x > float(c.get("minX", 0)) - 1 and p.x < float(c.get("maxX", 0)) + 1 and p.z > float(c.get("minZ", 0)) - 1 and p.z < 31.5


# ------------------------------------------------------------------ Spielstand
func _inst(name_: String) -> Node3D:
	var p: Node3D = parts.get(name_)
	return p.duplicate() as Node3D if p else Node3D.new()


func _clear(slot: String) -> Node3D:
	var n: Node3D = slots.get(slot)
	if n == null:
		n = Node3D.new()
		add_child(n)
		slots[slot] = n
	for c in n.get_children():
		n.remove_child(c)
		c.queue_free()
	return n


## Zustand übernehmen (Antwort von core.keller) und Laufzeit-Teile neu setzen, wenn sich etwas geändert hat
func apply_state(s: Dictionary) -> void:
	state = s
	if not ok:
		return
	var key := JSON.stringify([s.get("owned"), s.get("closed"), s.get("monitors"), s.get("rig"), s.get("security"), s.get("bench"), s.get("storage"), s.get("stock"), s.get("benchItem"), (s.get("parcels", []) as Array).map(func(p: Dictionary) -> String: return str(p.id))])
	if key == _key:
		return
	_key = key
	var owned: bool = s.get("owned", false)
	shell.visible = owned
	_door_parts(owned, s.get("closed", false))
	_monitors(int(s.get("monitors", 2)))
	_towers(int(s.get("rig", 1)))
	_security(int(s.get("security", 0)))
	_bench_extras(int(s.get("bench", 1)))
	_shelves(int(s.get("storage", 1)), s.get("stock", []))
	_bench_item(s.get("benchItem"))
	_parcels(s.get("parcels", []))
	var beacon := _clear("beacon")
	var b := _inst("beacon")
	beacon.add_child(b)
	for mi in b.find_children("*", "MeshInstance3D", true, false):
		if (mi as MeshInstance3D).get_aabb().size.y > 0.08:
			(mi as MeshInstance3D).material_override = _beacon_mat


func _door_parts(owned: bool, closed: bool) -> void:
	for k in ["door_sign_locked", "door_sign_open", "door_seal"]:
		_clear(k)
	if not owned:
		(slots.door_sign_locked as Node3D).add_child(_inst("door_sign_locked"))
	else:
		(slots.door_sign_open as Node3D).add_child(_inst("door_sign_open"))
	if closed:
		(slots.door_seal as Node3D).add_child(_inst("door_seal"))


func _monitors(n: int) -> void:
	var h := _clear("monitors")
	var lower := mini(4, n)
	var upper := n - lower
	for i in lower:
		var x := (i - (lower - 1) / 2.0) * 0.58
		var m := _inst("monitor_low_" + SCREENS_LOW[i])
		m.position = Vector3(x, 0.75, -0.18 + absf(x) * 0.14)
		m.rotation.y = -x * 0.38
		h.add_child(m)
	if upper > 0:
		h.add_child(_inst("monitor_arm"))
		for i in upper:
			var x := (i - (upper - 1) / 2.0) * 0.62
			var m := _inst("monitor_high_" + (SCREENS_HIGH[i] if i < SCREENS_HIGH.size() else "code"))
			m.position = Vector3(x, 1.12, -0.3 + absf(x) * 0.1)
			m.rotation.y = -x * 0.3
			h.add_child(m)


func _towers(n: int) -> void:
	var h := _clear("towers")
	for i in n:
		var t := _inst("tower")
		if i == 0:
			t.position = Vector3(1.42, 0, -0.12)
			t.rotation.y = -PI / 2.0
		else:
			t.position = Vector3(-0.95 + (i - 1) * 0.26, 0, -0.12)
		h.add_child(t)


func _security(lvl: int) -> void:
	var h := _clear("security")
	for i in mini(lvl, 3):
		h.add_child(_inst("security_%d" % i))


func _bench_extras(lvl: int) -> void:
	var h := _clear("bench_extras")
	if lvl >= 3:
		h.add_child(_inst("bench_lvl3"))
	elif lvl >= 2:
		h.add_child(_inst("bench_lvl2"))


func _shelves(lvl: int, stock: Array) -> void:
	# Regale/Bestand liegen in Weltkoordinaten (wie im Hauptspiel unter der Lagergruppe ohne Versatz)
	var sh := _clear("shelves")
	var st := _clear("stock")
	sh.transform = Transform3D(Basis(), Vector3(0, KELLER_Y, 0))
	st.transform = Transform3D(Basis(), Vector3(0, KELLER_Y, 0))
	var xs: Array = SHELF_X.slice(0, maxi(1, lvl))
	for x in xs:
		var s := _inst("shelf")
		s.position = Vector3(x, 0, 22.38)
		sh.add_child(s)
	var per_board := 4
	for i in mini(stock.size(), xs.size() * 4 * per_board):
		var it: Dictionary = stock[i]
		var shelf := i / (4 * per_board)
		var board := (i % (4 * per_board)) / per_board
		var slot := i % per_board
		var kind := str(it.kind)
		var obj := _inst("stock_desktop" if kind == "desktop" else ("stock_laptop" if kind == "laptop" else ("stock_phone" if kind == "phone" else "stock_box")))
		obj.position = Vector3(float(xs[shelf]) - 0.42 + slot * 0.28, 0.1 + board * 0.583 + 0.0125, 22.4)
		if it.get("stolen", false):
			obj.add_child(_inst("stolen_mark"))
		st.add_child(obj)


func _bench_item(it: Variant) -> void:
	var h := _clear("bench_item")
	if it == null:
		return
	var kind := str(it.kind)
	h.add_child(_inst("bench_desktop" if kind == "desktop" else ("bench_laptop" if kind == "laptop" else ("bench_phone" if kind == "phone" else "bench_box"))))


## Pakete an den Ablageplätzen (bzw. dort, wo sie abgelegt wurden): E = auspacken (ins Kellerlager)
func _parcels(list: Array) -> void:
	var wanted := {}
	for p in list:
		wanted[str(p.id)] = p
	for id in parcels.keys():
		if not wanted.has(id):
			remove_child(parcels[id])
			(parcels[id] as Node).queue_free()
			parcels.erase(id)
	var spots: Array = meta.get("parcelSpots", [[43.0, 23.0]])
	for id: String in wanted:
		if parcels.has(id):
			continue
		var p: Dictionary = wanted[id]
		var ip := InteractPoint.new()
		ip.name = "Paket_" + id
		var loc: Variant = p.get("loc")
		if loc is Dictionary and str(loc.get("loc", "")) == "world":
			ip.position = Vector3(float(loc.x), float(loc.y) + KELLER_Y, float(loc.z))
			ip.rotation.y = float(loc.get("ry", 0.0))
		else:
			var sp: Array = spots[clampi(int(p.spot), 0, spots.size() - 1)]
			ip.position = Vector3(float(sp[0]), KELLER_Y, float(sp[1]))
		ip.add_child(_inst("parcel"))
		var lab := Label3D.new()
		lab.text = "PAKET %s\n%d Teil(e)" % [p.orderNumber, int(p.count)]
		lab.font_size = 18
		lab.pixel_size = 0.0015
		lab.position = Vector3(0, 0.16, 0.175)
		lab.modulate = Color(0.12, 0.12, 0.12)
		lab.outline_size = 0
		ip.add_child(lab)
		ip.reach = 1.8
		var pid := id
		ip.prompt_cb = func() -> String: return "Paket %s auspacken (%d Teil(e))" % [p.orderNumber, int(p.count)]
		ip.act_cb = func() -> void: unpack(pid)
		ip.add_to_group("interactable")
		add_child(ip)
		parcels[id] = ip


func unpack(id: String) -> void:
	if not core_call.is_valid():
		return
	var r: Dictionary = await core_call.call("underground/underground.unpackParcel", [id])
	if not r.get("ok", false):
		message.emit("Nicht möglich", str(r.get("error", "")))
	elif r.value != null and str(r.value) != "":
		message.emit("Nicht möglich", str(r.value))
	else:
		message.emit("Keller", "Paket ausgepackt und eingelagert.")
		refresh()


## Zustand beim Kern abfragen
func refresh() -> void:
	if not core_call.is_valid():
		return
	var r: Dictionary = await core_call.call("core.keller", [])
	if r.get("ok", false):
		apply_state(r.value)


func _process(delta: float) -> void:
	if not ok:
		return
	_t += delta
	var alarm: bool = state.get("alarm", false)
	var on := alarm and sin(_t * 8.0) > 0.0
	_beacon_mat.emission_energy_multiplier = (3.0 if on else 0.3) if alarm else 0.0
	if _neon:
		_neon.light_color = Color("ff3030") if on else Color("a45cff")
	# Versiegelt, während die Spielfigur unten ist: hinausbegleiten
	if state.get("closed", false) and state.get("owned", false) and inside(player.global_position):
		go_up()
		message.emit("Razzia", "Die Ermittler haben dich aus dem Keller begleitet. Die Tür ist versiegelt.")
