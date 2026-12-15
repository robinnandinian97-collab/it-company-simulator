class_name OfficeStations
extends Node
## G12 · Bedienpunkte im Firmengebäude wie im Hauptspiel (src/world/rooms/*.ts): Empfangsrechner, Kaffee, Labor-
## geräte, Netzwerkdosen, Racks, USV, Klima, Zutrittskontrolle, Schubladen, Arbeitsplätze, Whiteboard, Drucker,
## Diagnose-PC mit Prüfstand, Werkbank, Altgeräte, Ersatzteillager mit Lieferung, Gespräche mit Mitarbeitern und
## Besuchern. Inhalte und Regeln liegen im Kern (core/officeInfo.ts: core.officeInteract / core.infoAction) – hier
## nur Bedienpunkte, Anzeige im Info-Fenster und das, was die Welt selbst betrifft (Tür, Kaffee-Tempo, Karton).
## Außerdem: Raumwechsel an den Kern melden (store.trackVisit – Mission „Rundgang“).

const SERVER_DOOR := Vector2(20.5, 7.0)
const DELIVERY_AT := Vector3(6.25, 0.0, 2.7)

var world: Node                 ## world_main (core_call, open_tool, player, builder, _ui)
var panel: InfoPanel
var points := {}                ## Bedienpunkt-ID → InteractPoint
var server_door: Door
var delivery: Carriable
var _last: Dictionary = {}      ## zuletzt gezeigtes Info-Fenster (für Schaltflächen, die es offen lassen)
var _boost_t := 0.0
var _room := ""
var _room_acc := 0.0
var _people_acc := 0.0
var _emp_points := {}           ## Mitarbeiter-ID → InteractPoint
var _visitor_point: InteractPoint
var _busy := false
var devices := {}               ## Geräte-ID → ShopDevice (Kundengeräte aus der Geräteannahme)
var _held_device := ""          ## an den Kern gemeldetes Gerät in der Hand

const COUNTER_SPOTS := [Vector3(6.96, 1.12, 3.4), Vector3(6.96, 1.12, 2.8), Vector3(6.96, 1.12, 4.1)]
const BENCH := Vector3(23.5, 0.908, 12.38)
const TYPE_LABEL := {"laptop": "Notebook", "desktop": "Desktop-PC", "printer": "Drucker"}


func setup(meta: Dictionary) -> void:
	panel = InfoPanel.new()
	panel.name = "BueroInfo"
	world._ui.add_child(panel)
	panel.closed.connect(func() -> void: world._ui_changed())
	for it: Dictionary in meta.get("interactables", []):
		_station(meta, it)
	# Werkbank (Bauteile, Werkzeug, Prüfstand) – im Hauptspiel einzeln aufhebbare Gegenstände
	_point("bench-parts", world._edge_point(meta, 17.5, 15.95), 2.2, func() -> String: return "Bauteile auf der Werkbank ansehen", func() -> void: run("bench-parts"))
	# Paketstation „PaketBox 24/7“ (Erweiterung W2): Terminal vorn in der Mitte, Fächer öffnen per Abholcode
	var ps: Dictionary = world.builder.streetscape.street.get("parcelStation", {}) if world.builder.streetscape else {}
	if not ps.is_empty():
		_point("parcel-station", Vector3(float(ps.x), 1.0, float(ps.rect.maxZ) + 0.12), 2.6, _parcel_prompt, func() -> void: run("parcel-station"))
	_setup_server_door()
	world.player.dropped.connect(_on_dropped)
	_visitor_point = _point("visitor", Vector3(0, -100, 0), 3.2, _visitor_prompt, func() -> void: run("visitor"))
	sync_state()


## Bedienpunkt aus firmengebaeude.json (Position, Name, Text wie im Hauptspiel)
func _station(meta: Dictionary, it: Dictionary) -> void:
	var id := str(it.id)
	var pos: Vector3 = world._edge_point(meta, float(it.x), float(it.z))
	var reach := maxf(2.0, float(it.get("range", 2.4)))
	var text := str(it.get("prompt", it.get("name", id)))
	var fixed := func() -> String: return text
	match id:
		"main-computer", "pc-montage", "cellar-door":
			return   # eigene Bedienpunkte (NexOS, PC-Montage, Keller)
		"lab-laptop", "monitoring":
			# Hauptaktion (Werkzeugfenster) hat world_main; hier die Zweitaktion mit F an dessen Bedienpunkt
			var own := world.builder.root.get_node_or_null("Labor_Laptop" if id == "lab-laptop" else "Monitoring_Konsole") as InteractPoint
			if own:
				var alt := "Topologie ansehen" if id == "lab-laptop" else "Monitoring-Übersicht"
				own.alt_prompt_cb = func() -> String: return alt
				own.alt_cb = func() -> void: run(id + ":alt")
				points[id] = own
			return
		"coffee":
			_point(id, pos, reach, func() -> String: return "Noch einen Kaffee trinken" if _boost_t > 0.0 else "Kaffee trinken", func() -> void: run(id))
		"printer":
			_point(id, pos, reach, func() -> String: return "Testseite drucken" if int(CoreClient.state.get("printer", {}).get("toner", 100)) > 0 else "Toner wechseln (89 €)", func() -> void: run(id))
		"badge-reader":
			_point(id, pos, 1.8, func() -> String: return "Serverraum verriegeln" if server_door and not server_door.locked else "Zugangskarte vorhalten", badge)
		"parts-shelf":
			_point(id, pos, reach, func() -> String: return "Lieferung einlagern" if _carrying_delivery() else text, shelf)
		"drawer-pedestal", "drawer-workbench":
			_point(id, pos, reach, func() -> String: return "Schublade öffnen", func() -> void: run(id))
		_:
			if id.begins_with("socket-"):
				_point(id, pos, reach, fixed, func() -> void: run("socket", id.trim_prefix("socket-")))
			elif id.begins_with("rack-"):
				_point(id, pos, reach, fixed, func() -> void: run("rack", id.trim_prefix("rack-")))
			else:
				_point(id, pos, reach, fixed, func() -> void: run(id))


func _point(id: String, pos: Vector3, reach: float, prompt: Callable, act: Callable) -> InteractPoint:
	var ip := InteractPoint.new()
	ip.name = "Buero_" + id.replace(":", "_")
	ip.position = pos
	ip.reach = reach
	ip.prompt_cb = prompt
	ip.act_cb = act
	ip.add_to_group("interactable")
	world.builder.root.add_child(ip)
	points[id] = ip
	return ip


## ---------------------------------------------------------------- Kern-Aufrufe und Info-Fenster
func run(id: String, arg: Variant = null) -> void:
	if _busy:
		return
	_busy = true
	var r: Dictionary = await world.core_call("core.officeInteract", [id, arg])
	_busy = false
	handle(r)


func handle(r: Dictionary) -> void:
	if not r.get("ok", false):
		world._on_core_event("notify", {"kind": "warning", "title": "Nicht möglich", "text": str(r.get("error", "Spielkern nicht verbunden"))})
		return
	var v: Variant = r.get("value")
	if not v is Dictionary:
		return
	if v.get("locker") != null and int(v.locker) > 0:
		Sfx.play("door", 0.5)   # Fach öffnet (Meldung mit dem Inhalt kommt vom Kern)
	if v.get("boost") != null:
		_boost_t = float(v.boost)
		world.player.boost = float(v.get("speed", 1.15))
	for o: Dictionary in v.get("opens", []):
		panel.close()
		world.open_tool(str(o.kind), o.get("args", []))
		return
	if v.get("info") is Dictionary:
		show_info(v.info)
	elif not bool(v.get("close", true)) and not _last.is_empty():
		show_info(_last)


## Info-Fenster aus dem Kern zeigen (auch für Ereignis „info“ – Fenster, die der Kern von sich aus öffnet)
func show_info(w: Dictionary) -> void:
	_last = w
	var acts: Array = []
	for a: Dictionary in w.get("actions", []):
		var n := int(a.n)
		acts.append({"label": str(a.label), "primary": bool(a.get("primary", false)), "run": func() -> void: action(n)})
	panel.open(str(w.get("title", "")), str(w.get("subtitle", "")) if w.get("subtitle") != null else "", w.get("sections", []), acts, w.get("learn", {}) if w.get("learn") is Dictionary else {}, str(w.get("tag", "")) if w.get("tag") != null else "")
	world._ui_changed()


func action(n: int) -> void:
	var vals := panel.values()
	var r: Dictionary = await world.core_call("core.infoAction", [n, vals])
	if not r.get("ok", false) and not _last.is_empty():
		show_info(_last)
	handle(r)


func _parcel_prompt() -> String:
	var n := 0
	for o: Dictionary in CoreClient.state.get("gearShop", {}).get("orders", []):
		if str(o.get("status", "")) == "abholbereit":
			n += 1
	return "Sendung abholen (%d)" % n if n > 0 else "Terminal bedienen"


## ---------------------------------------------------------------- Zutrittskontrolle Serverraum
func _setup_server_door() -> void:
	for d: Door in world.builder.doors:
		if Vector2(d.position.x, d.position.z).distance_to(SERVER_DOOR) < 0.8:
			server_door = d
	if server_door:
		server_door.locked_prompt = "Verriegelt – Zugangskarte am Kartenleser vorhalten"


func badge() -> void:
	if server_door == null:
		return
	if server_door.locked:
		server_door.set_locked(false)
		run("badge-reader")
	else:
		server_door.set_locked(true)
		run("badge-reader", "lock")


## ---------------------------------------------------------------- Lieferung (Karton am Empfang → Ersatzteillager)
func _carrying_delivery() -> bool:
	return delivery != null and world.player.carried == delivery


func shelf() -> void:
	if _carrying_delivery():
		var r: Dictionary = await world.core_call("core.officeInteract", ["parts-shelf:delivery", null])
		if r.get("ok", false):
			world.player.carried = null
			delivery.queue_free()
			delivery = null
		handle(r)
		return
	run("parts-shelf")


## ---------------------------------------------------------------- Kundengeräte (Werkstatt-Reparatur)
func _device_loc(id: String) -> Dictionary:
	var it: Variant = CoreClient.state.get("items", {}).get(id)
	return it if it is Dictionary else {}


func _sync_devices() -> void:
	var st: Dictionary = CoreClient.state
	var busy := []   # Tickets, deren PC gerade offen in der PC-Montage liegt (Gerät dort nicht als Gegenstand)
	for b in [st.get("pcBuild"), st.get("expansion", {}).get("parked") if st.get("expansion") is Dictionary else null]:
		if b is Dictionary and b.get("ticketId") != null:
			busy.append(str(b.ticketId))
	var want := {}
	for d: Dictionary in (st.get("devices", {}) as Dictionary).get("list", []) if st.get("devices") is Dictionary else []:
		var loc := _device_loc(str(d.id))
		if str(d.get("stage", "")) != "abgeschlossen" and str(loc.get("loc", "world")) != "gone" and not busy.has(str(d.get("ticketId", ""))):
			want[str(d.id)] = d
	for id: String in devices.keys():
		if not want.has(id) and world.player.carried != devices[id]:
			(devices[id] as Node).queue_free()
			devices.erase(id)
	var i := 0
	for id: String in want:
		if devices.has(id):
			continue
		var d: Dictionary = want[id]
		var sd := ShopDevice.make_shop(id, str(d.get("type", "laptop")), "%s %s %s" % [TYPE_LABEL.get(str(d.get("type", "")), "Gerät"), str(d.get("manufacturer", "")), str(d.get("model", ""))])
		sd.open_card = func(did: String) -> void: run("device", did)
		world.builder.root.add_child(sd)
		var loc := _device_loc(id)
		if str(loc.get("loc", "")) == "world":
			sd.global_position = Vector3(float(loc.x), float(loc.y) + sd.half_height + 0.01, float(loc.z))
			sd.global_rotation = Vector3(0, float(loc.get("ry", 0.0)), 0)
		else:
			var spot: Vector3 = COUNTER_SPOTS[i % COUNTER_SPOTS.size()]
			sd.global_position = spot + Vector3(0, sd.half_height + 0.01, 0)
			sd.global_rotation = Vector3(0, PI / 2.0, 0)
			i += 1
		devices[id] = sd


func _report(id: String, loc: Dictionary) -> void:
	world.core_call("store.setItemLocation", [id, loc])


func _on_dropped(c: Carriable) -> void:
	if c is ShopDevice:
		var p := c.global_position
		_held_device = ""
		_report((c as ShopDevice).device_id, {"loc": "world", "x": p.x, "y": p.y - c.half_height, "z": p.z, "ry": c.global_rotation.y})


func _device_on_bench() -> String:
	for id: String in devices:
		var loc := _device_loc(id)
		if str(loc.get("loc", "")) == "world" and Vector2(float(loc.x) - BENCH.x, float(loc.z) - BENCH.z).length() < 0.35 and absf(float(loc.y) - BENCH.y) < 0.15:
			return id
	return ""


func _build_here() -> bool:
	var st: Dictionary = CoreClient.state
	var ex: Dictionary = st.get("expansion", {}) if st.get("expansion") is Dictionary else {}
	var active := str(ex.get("activeBench", "main"))
	return (st.get("pcBuild") is Dictionary) if active == "main" else (ex.get("parked") is Dictionary)


## Montageplatz (Reparatur-Werkbank Ostwand) wie im Hauptspiel: Gerät abstellen, untersuchen oder PC-Montage
func montage_prompt() -> String:
	if world.player.carried is ShopDevice:
		return "Kundengerät auf den Montageplatz stellen"
	if _build_here():
		return "PC-Montage öffnen"
	return "Kundengerät untersuchen" if _device_on_bench() != "" else "PC-Montage öffnen"


func montage_act() -> void:
	if world.player.carried is ShopDevice:
		var sd := world.player.carried as ShopDevice
		if _build_here():
			world._on_core_event("notify", {"kind": "warning", "title": "Nicht möglich", "text": "Der Montageplatz ist belegt. Stelle den aktuellen PC fertig."})
			return
		if _device_on_bench() != "":
			world._on_core_event("notify", {"kind": "warning", "title": "Nicht möglich", "text": "Auf dem Montageplatz steht bereits ein Gerät."})
			return
		world.player.carried = null
		sd.set_carried(false)
		sd.global_position = BENCH + Vector3(0, sd.half_height + 0.01, 0)
		sd.global_rotation = Vector3.ZERO
		_held_device = ""
		_report(sd.device_id, {"loc": "world", "x": BENCH.x, "y": BENCH.y, "z": BENCH.z, "ry": 0.0})
		Sfx.play("place")
		return
	await world.core_call("company/expansion.useBench", ["main"])
	var on := _device_on_bench()
	if not (CoreClient.state.get("pcBuild") is Dictionary) and on != "":
		run("device", on)
	else:
		world.open_tool("pcbuild", [])


## Zustand des Kerns übernehmen: Serverraum-Freigabe, Lieferkarton, Kundengeräte
func sync_state() -> void:
	_sync_devices()
	var flags: Array = CoreClient.state.get("progress", {}).get("flags", [])
	if server_door and not CoreClient.state.is_empty():
		var unlocked := flags.has("serverroom-unlocked")
		# Freigabe aus dem Spielstand übernehmen; verriegeln geht danach nur am Kartenleser (wie im Hauptspiel)
		if unlocked and server_door.get_meta("flag_seen", false) == false:
			server_door.set_locked(false)
		elif not unlocked:
			server_door.set_locked(true)
		server_door.set_meta("flag_seen", unlocked)
	var want := flags.has("delivery-arrived") and not flags.has("delivery-stored")
	if want and delivery == null:
		delivery = Carriable.make("Lieferung Büro-Express", Vector3(0.5, 0.34, 0.4), Color("a4774a"))
		delivery.name = "Lieferkarton"
		world.builder.root.add_child(delivery)
		delivery.global_position = DELIVERY_AT + Vector3(0, 0.19, 0)
	elif not want and delivery != null and world.player.carried != delivery:
		delivery.queue_free()
		delivery = null


## ---------------------------------------------------------------- Mitarbeiter und Besucher
func _visitor_prompt() -> String:
	var vis: Dictionary = {}
	for v: Dictionary in CoreClient.state.get("visitors", {}).get("list", []):
		if str(v.get("id", "")) == world.office_people.visitor_id:
			vis = v
	return "Kunden begrüßen und hereinbitten" if str(vis.get("status", "")) == "wartet" else "Gespräch führen"


func _sync_people() -> void:
	var op: OfficePeople = world.office_people
	if op == null:
		return
	for id: String in op.staff.keys():
		var h: Node3D = op.staff[id].human
		if not _emp_points.has(id):
			var eid := id
			var emp_name := ""
			for e: Dictionary in CoreClient.state.get("company", {}).get("employees", []):
				if str(e.id) == id:
					emp_name = str(e.name)
			var ip := _point("emp:" + id, Vector3.ZERO, 2.0, func() -> String: return "Gespräch führen (%s)" % emp_name, func() -> void:
				op.talk_to(eid)
				run("emp", eid))
			ip.alt_prompt_cb = func() -> String: return "Personalakte"
			ip.alt_cb = func() -> void: run("emp:file", eid)
			_emp_points[id] = ip
		if is_instance_valid(h):
			(_emp_points[id] as InteractPoint).global_position = h.global_position + Vector3(0, 1.0, 0)
	for id: String in _emp_points.keys():
		if not op.staff.has(id):
			(_emp_points[id] as Node).queue_free()
			_emp_points.erase(id)
			points.erase("emp:" + id)
	var vh: Node3D = op.visitor
	_visitor_point.global_position = vh.global_position + Vector3(0, 1.1, 0) if is_instance_valid(vh) else Vector3(0, -100, 0)


## ---------------------------------------------------------------- Ablauf
func _process(delta: float) -> void:
	# Kundengerät aufgehoben → Kern meldet „in der Hand“ (Übergabe am Empfang geht auch aus der Hand)
	if world.player.carried is ShopDevice and _held_device != (world.player.carried as ShopDevice).device_id:
		_held_device = (world.player.carried as ShopDevice).device_id
		_report(_held_device, {"loc": "hand"})
	if _boost_t > 0.0:
		_boost_t -= delta
		if _boost_t <= 0.0:
			world.player.boost = 1.0
			world._on_core_event("notify", {"kind": "info", "title": "", "text": "Die Wirkung des Kaffees lässt nach."})
	_people_acc += delta
	if _people_acc > 0.25:
		_people_acc = 0.0
		_sync_people()
	_room_acc += delta
	if _room_acc > 0.5:
		_room_acc = 0.0
		var p: Vector3 = world.player.global_position
		var rid: String = world.builder.room_id_at(p.x, p.z)
		if rid != "" and rid != _room and CoreClient.online:
			world.core_call("store.trackVisit", [rid])
			world.core_call("store.setRoom", [world.builder.room_at(p.x, p.z)])
		_room = rid
