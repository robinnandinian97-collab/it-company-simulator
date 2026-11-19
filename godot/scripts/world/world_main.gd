extends Node3D
## Hauptszene der Godot-Welt: baut Firmengebäude, Firmengelände und Stadt aus res://data/world.json (Phase 4),
## steuert die Third-Person-Figur, Türen, tragbare Kartons und die Firmenfahrzeuge (Phase 5) und verbindet sich mit
## dem Spielkern: Uhr, Spielerposition, Ausbauflächen (Türen), Fuhrpark (Fahrzeuge, Parkposition).
##
## Startparameter (nach „--“):
##   --worldtest            automatische Prüfung (auch headless): Begehbarkeit, Türen, Tragen, Fahrzeuge
##   --traffictest          automatische Verkehrsprüfung (Phase 6): 10 Minuten Verkehr in Sekunden durchgerechnet
##   --traffic-seed=N       Startbelegung des Verkehrs (Tests mit verschiedenen Verteilungen)
##   --traffic=N            Anzahl KI-Fahrzeuge (Standard je Grafikstufe: low 25, medium 50, high 70; 0 = aus)
##   --benchmark[=ORDNER]   Leistungsmessung an festen Blickpunkten, optional Bildschirmfotos in ORDNER
##   --gfx=low|medium|high  Grafikstufe

var builder := WorldBuilder.new()
var env: Environment
## Grafikstufe: low | medium | high (Startparameter --gfx=…; Standard medium). Ausbau zu Einstellungen in Phase 10.
var quality := "medium"
var player: Player
var sun: DirectionalLight3D
## Fahrzeuge des Fuhrparks: Fahrzeug-ID → CompanyVehicle
var vehicles := {}
## Fahrzeug, in dem die Figur gerade sitzt (null = zu Fuß)
var driving: CompanyVehicle = null
## KI-Verkehr (Phase 6)
var traffic: Traffic
var _hud: Label
var _prompt: Label
var _help: Label
var _pose_acc := 0.0
var _hud_acc := 0.0
var _testing := false


func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--gfx="):
			quality = a.get_slice("=", 1)
	_environment()
	builder.build(self)
	_apply_quality()
	player = Player.new()
	add_child(player)
	player.add_to_group("door_sensor")
	player.interact_requested.connect(_on_interact)
	var sp: Dictionary = builder.building.grounds.spawn
	player.place(sp.x, sp.z, sp.yaw)
	player.camera.current = true
	_build_hud()
	_setup_traffic()
	print("[Welt] aufgebaut in %d ms · %d Meshes · %d Kollisionsformen · %d Beschriftungen · %d Lichter · %d Instanzen (Bäume/Laternen) · %d Türen" % [builder.stats.build_ms, builder.stats.meshes, builder.stats.shapes, builder.stats.labels, builder.stats.lights, builder.stats.multimesh_instances, builder.doors.size()])

	CoreClient.state_changed.connect(_on_state_changed)
	CoreClient.connected.connect(_on_connected)
	_on_state_changed(["expansion", "fleet"])

	var args := OS.get_cmdline_user_args()
	if "--worldtest" in args:
		_testing = true
		traffic.set_physics_process(false)  # Begehbarkeitstest ohne Verkehr (eigener Verkehrstest)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_worldtest()
	if "--traffictest" in args:
		_testing = true
		_traffictest()
	for a in args:
		if a.begins_with("--benchmark"):
			_benchmark(a.get_slice("=", 1) if "=" in a else "")


func _environment() -> void:
	env = Environment.new()
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color("4f7fbf")
	sky_mat.sky_horizon_color = Color("b9cde0")
	sky_mat.ground_horizon_color = Color("b9cde0")
	sky_mat.ground_bottom_color = Color("6b7a63")
	sky.sky_material = sky_mat
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.8
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.0
	env.ssao_enabled = true
	env.ssao_intensity = 1.2
	env.glow_enabled = true
	env.glow_intensity = 0.4
	env.fog_enabled = true
	env.fog_light_color = Color("b9cde0")
	env.fog_density = 0.0008
	env.fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	sun = DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-52, -35, 0)
	sun.light_energy = 1.25
	sun.light_color = Color("fff4e2")
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 140.0
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	add_child(sun)


## Effekte je Grafikstufe (gemessen mit --benchmark, siehe MIGRATION_FORTSCHRITT.md)
func _apply_quality() -> void:
	var vp := get_viewport()
	match quality:
		"low":
			env.ssao_enabled = false
			env.glow_enabled = false
			sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
			sun.directional_shadow_max_distance = 70.0
			RenderingServer.directional_shadow_atlas_set_size(2048, true)
			vp.msaa_3d = Viewport.MSAA_DISABLED
			vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA
		"high":
			env.ssao_enabled = true
			env.glow_enabled = true
			sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
			sun.directional_shadow_max_distance = 160.0
			vp.msaa_3d = Viewport.MSAA_4X
		_:
			quality = "medium"
			env.ssao_enabled = false
			env.glow_enabled = true
			sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
			sun.directional_shadow_max_distance = 110.0
			vp.msaa_3d = Viewport.MSAA_DISABLED
			vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA
	if "--nolights" in OS.get_cmdline_user_args():
		for n in find_children("*", "OmniLight3D", true, false):
			n.visible = false
	print("[Welt] Grafikstufe: %s" % quality)


func _build_hud() -> void:
	var ui := CanvasLayer.new()
	add_child(ui)
	var panel := PanelContainer.new()
	panel.position = Vector2(12, 12)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.06, 0.08, 0.11, 0.72)
	style.set_content_margin_all(10)
	style.set_corner_radius_all(6)
	panel.add_theme_stylebox_override("panel", style)
	ui.add_child(panel)
	var box := VBoxContainer.new()
	panel.add_child(box)
	_hud = Label.new()
	box.add_child(_hud)
	_help = Label.new()
	_help.modulate = Color(1, 1, 1, 0.65)
	box.add_child(_help)
	# Bedienhinweis unten in der Mitte (E – Tür öffnen …)
	_prompt = Label.new()
	_prompt.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_prompt.position.y -= 90
	_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt.add_theme_font_size_override("font_size", 22)
	_prompt.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.8))
	_prompt.add_theme_constant_override("outline_size", 8)
	ui.add_child(_prompt)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_ESCAPE:
			Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		elif event.keycode == KEY_E and driving:
			exit_vehicle()


func _process(delta: float) -> void:
	# Spieluhr des Kerns läuft, solange gespielt wird (Maus gefangen)
	if not _testing:
		CoreClient.set_clock_running(Input.mouse_mode == Input.MOUSE_MODE_CAPTURED)
	_pose_acc += delta
	if _pose_acc >= 0.5 and CoreClient.online:
		_pose_acc = 0.0
		if driving:
			CoreClient.send_pose(driving.global_position, driving.heading(), driving.vehicle_id)
		else:
			CoreClient.send_pose(player.global_position, player.facing_yaw())
	_hud_acc += delta
	if _hud_acc >= 0.2:
		_hud_acc = 0.0
		_update_hud()


func _update_hud() -> void:
	var p := driving.global_position if driving else player.global_position
	var place := builder.room_at(p.x, p.z)
	if place == "":
		var street := builder.street_near(p.x, p.z)
		place = street if street != "" else "Stadt"
	var core := "Kern: nicht verbunden"
	if CoreClient.online:
		var c: Dictionary = CoreClient.clock
		core = "%s · Tag %d, %s Uhr%s" % [CoreClient.format_money(float(CoreClient.state.get("company", {}).get("money", 0.0))), int(c.get("day", 1)), CoreClient.format_clock(int(c.get("minute", 0))), "" if c.get("running", false) else " (Uhr steht)"]
	var extra := ""
	if driving:
		extra = "\n%s · %s · %d km/h" % [driving.def.get("name", "Fahrzeug"), driving.plate, int(round(driving.speed_kmh()))]
	_hud.text = "%s\n%s · x %.1f  z %.1f%s%s\n%d FPS · %d Draw Calls" % [
		core, place, p.x, p.z, "  [Flug]" if player.flying else "", extra,
		Engine.get_frames_per_second(), int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)),
	]
	if driving:
		_help.text = "W Gas · S Bremse/rückwärts · A/D lenken · Leertaste Handbremse · E aussteigen"
		_prompt.text = ""
	else:
		_help.text = "Klick: Steuerung · WASD · Umschalt rennen · Leertaste springen · Mausrad Abstand · E bedienen · F Flugmodus · Esc Maus frei"
		_prompt.text = player.prompt()


## ---------------------------------------------------------------- Verkehr
func _setup_traffic() -> void:
	var count: int = {"low": 25, "medium": 50, "high": 70}.get(quality, 50)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--traffic="):
			count = int(a.get_slice("=", 1))
	traffic = Traffic.new()
	traffic.name = "Traffic"
	add_child(traffic)
	traffic.obstacle_provider = _traffic_obstacles
	var seed := 4711
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--traffic-seed="):
			seed = int(a.get_slice("=", 1))
	traffic.setup(builder.data, count, seed)
	print("[Verkehr] %d Fahrzeuge, %d Spuren, %d Abbiegewege, %d Ampelkreuzungen" % [traffic.cars.size(), traffic.lanes.size(), traffic.conns.size(), traffic.signals.size()])


## Hindernisse für den Verkehr: Spielfigur (zu Fuß) und alle Firmenfahrzeuge (Kreise entlang der Längsachse)
func _traffic_obstacles() -> Array:
	var out: Array = []
	if player.active and not player.flying:
		out.append({"pos": Vector2(player.global_position.x, player.global_position.z), "r": 0.45})
	for v in vehicles.values():
		var c: CompanyVehicle = v
		var fwd := c.global_transform.basis.z
		var L: float = c.def.length
		var r: float = float(c.def.width) / 2.0 + 0.1
		for k in [-1.0, 0.0, 1.0]:
			var p: Vector3 = c.global_position + fwd * (k * (L / 2.0 - r))
			out.append({"pos": Vector2(p.x, p.z), "r": r})
	return out


## ---------------------------------------------------------------- Interaktion
func _on_interact(target: Node) -> void:
	if target is Door:
		(target as Door).toggle(player.global_position)
	elif target is Carriable:
		player.pick_up(target)
	elif target is CompanyVehicle:
		if player.carried:
			player.drop()
		enter_vehicle(target)


func enter_vehicle(v: CompanyVehicle) -> void:
	if driving:
		return
	driving = v
	player.set_active(false)
	v.set_driven(true)


func exit_vehicle() -> void:
	if not driving:
		return
	var v := driving
	driving = null
	v.set_driven(false)
	var p := v.exit_point()
	player.place(p.x, p.z, v.heading())
	player.set_active(true)
	player.camera.current = true
	# Parkposition im Spielstand (Kern) übernehmen
	if CoreClient.online:
		var r: Dictionary = await CoreClient.call_core("field/fieldservice.parkVehicle", [v.vehicle_id, v.global_position.x, v.global_position.z, v.heading()])
		if r.ok and r.value != null:
			push_warning("Parkposition nicht gespeichert: %s" % str(r.value))


## ---------------------------------------------------------------- Kernzustand
func _on_connected() -> void:
	# Gespeicherte Position aus dem Kern übernehmen (nur Positionen der Godot-Welt)
	var pl: Variant = CoreClient.player
	if pl is Dictionary and pl.get("world", "") == "godot" and pl.get("position") is Array:
		var pos: Array = pl.position
		player.place(float(pos[0]), float(pos[2]), float(pl.get("rotation", 0.0)))
	_on_state_changed(["expansion", "fleet"])


func _on_state_changed(keys: Array) -> void:
	if keys.has("expansion"):
		var rooms: Array = CoreClient.state.get("expansion", {}).get("rooms", [])
		builder.set_leased(rooms)
	if keys.has("fleet") and not _testing:
		sync_fleet(CoreClient.state.get("fleet", {}).get("vehicles", []))


## Fuhrpark aus dem Kern spiegeln: neue Fahrzeuge erscheinen auf ihrem Stellplatz, verkaufte verschwinden.
## Bereits vorhandene Fahrzeuge behalten ihre Lage in der Welt (Godot ist für die Physik zuständig).
func sync_fleet(list: Array) -> void:
	var ids := {}
	for v in list:
		ids[str(v.id)] = true
		if vehicles.has(str(v.id)):
			continue
		var car := CompanyVehicle.create(v, data_vehicles().get("types", {}))
		add_child(car)
		var pose := _spawn_pose(v, car)
		car.place(pose.x, pose.z, pose.heading)
		vehicles[car.vehicle_id] = car
	for id in vehicles.keys():
		if not ids.has(id) and vehicles[id] != driving:
			vehicles[id].queue_free()
			vehicles.erase(id)


func data_vehicles() -> Dictionary:
	return builder.data.get("vehicles", {})


## Stellplatz: in der Firma die gespeicherte Position, beim Kunden dessen Stellplatz; belegte Plätze werden
## übersprungen (Ausweichplätze am Straßenrand).
func _spawn_pose(v: Dictionary, car: CompanyVehicle) -> Dictionary:
	var candidates: Array = []
	var at := str(v.get("at", "office"))
	if at == "office":
		candidates.append({"x": float(v.x), "z": float(v.z), "heading": float(v.heading)})
		for p in builder.building.grounds.parking:
			candidates.append({"x": float(p.x), "z": float(p.z), "heading": float(p.heading)})
	else:
		for plot in builder.city.plots:
			if plot.customerId == at:
				for s in plot.parking:
					candidates.append({"x": float(s.x), "z": float(s.z), "heading": atan2(-float(s.dirX), -float(s.dirZ))})
	for p in data_vehicles().get("overflowParking", []):
		candidates.append({"x": float(p.x), "z": float(p.z), "heading": float(p.heading)})
	for c in candidates:
		var free := true
		for other in vehicles.values():
			if Vector2(other.global_position.x - c.x, other.global_position.z - c.z).length() < float(car.def.length) * 0.75 + 1.0:
				free = false
				break
		if free:
			return c
	return candidates[0]


## ---------------------------------------------------------------- Automatische Prüfung
func _frames(n: int) -> void:
	for i in n:
		await get_tree().physics_frame


func _walk(yaw: float, seconds: float) -> Vector3:
	player.view_yaw = yaw
	player.use_override = true
	player.input_override = Vector2(0, 1)
	await _frames(int(seconds * Engine.physics_ticks_per_second))
	player.input_override = Vector2.ZERO
	await _frames(1)
	return player.global_position


func _drive(throttle: float, steer: float, seconds: float) -> void:
	driving.use_override = true
	driving.throttle_override = throttle
	driving.steer_override = steer
	await _frames(int(seconds * Engine.physics_ticks_per_second))


func _check(ok: bool, text: String, failures: Array[String]) -> void:
	print("WORLDTEST %s %s" % ["ok   " if ok else "FEHLER", text])
	if not ok:
		failures.append(text)


## Figur hinstellen, Ziel suchen lassen und E drücken
func _press_e_at(x: float, z: float, yaw: float) -> Node:
	player.place(x, z, yaw)
	await _frames(2)
	var t := player.target
	player.interact()
	await _frames(1)
	return t


func _door_at(at: float) -> Door:
	for d in builder.doors:
		if absf((d.position.x if d.axis == "x" else d.position.z) - at) < 0.01:
			return d
	return null


func _worldtest() -> void:
	var f: Array[String] = []
	await _frames(3)
	const NORTH := PI
	const SOUTH := 0.0
	const EAST := -PI / 2.0
	const WEST := PI / 2.0
	# --- Begehbarkeit (Phase 4)
	player.place(4.5, -1.6, NORTH)
	var p := await _walk(NORTH, 2.6)
	_check(p.z > 1.0 and p.z < 9.5 and builder.room_at(p.x, p.z) != "", "Eingang (Schiebetür) begehbar, Glaswand stoppt (z=%.2f, %s)" % [p.z, builder.room_at(p.x, p.z)], f)
	player.place(1.2, 3.5, WEST)
	p = await _walk(WEST, 1.5)
	_check(p.x > 0.2 and p.x < 0.8, "Außenwand West blockiert (x=%.2f)" % p.x, f)
	player.place(1.7, 2.0, SOUTH)
	p = await _walk(SOUTH, 1.5)
	_check(p.z > 0.2, "Fenster blockiert (z=%.2f)" % p.z, f)
	# --- Schiebetür: offen, solange jemand davorsteht; schließt danach
	var entrance := _door_at(4.5)
	player.place(4.5, -1.2, NORTH)
	await _frames(70)
	_check(entrance != null and entrance.is_open and entrance._amount > 0.95, "Schiebetür öffnet automatisch", f)
	player.place(4.5, -14.0, NORTH)
	await _frames(90)
	_check(entrance != null and not entrance.is_open and entrance._amount < 0.05, "Schiebetür schließt wieder", f)
	# --- Drehtür Flur → Netzwerk-Labor (x=13 an der Wand z=7)
	player.place(13.0, 8.4, SOUTH)
	p = await _walk(SOUTH, 1.2)
	_check(p.z > 7.15, "Geschlossene Tür blockiert (z=%.2f)" % p.z, f)
	var t := await _press_e_at(13.0, 8.0, SOUTH)
	await _frames(70)
	_check(t is Door and (t as Door).is_open, "Tür mit E geöffnet (%s)" % ("Tür" if t is Door else str(t)), f)
	p = await _walk(SOUTH, 2.0)
	_check(p.z < 6.0 and builder.room_at(p.x, p.z) == "Netzwerk-Labor", "durch die offene Tür ins Labor (z=%.2f, %s)" % [p.z, builder.room_at(p.x, p.z)], f)
	# --- Ausbaufläche: abgeschlossen → nach Anmietung aufschließbar
	builder.set_leased([])
	t = await _press_e_at(23.0, 8.25, EAST)
	await _frames(40)
	_check(t is Door and (t as Door).locked and not (t as Door).is_open, "Anbau-Tür abgeschlossen (E: %s)" % (t.interact_prompt(player) if t is Door else "kein Ziel"), f)
	p = await _walk(EAST, 1.5)
	_check(p.x < 24.0, "Anbau ohne Anmietung gesperrt (x=%.2f)" % p.x, f)
	builder.set_leased(["annex"])
	t = await _press_e_at(23.0, 8.25, EAST)
	await _frames(70)
	p = await _walk(EAST, 2.0)
	_check(p.x > 25.0 and builder.room_at(p.x, p.z) == "Flur Anbau", "Anbau nach Anmietung begehbar (x=%.2f, %s)" % [p.x, builder.room_at(p.x, p.z)], f)
	_on_state_changed(["expansion"])
	# --- Außenbereich
	player.place(4.5, -2.0, SOUTH)
	p = await _walk(SOUTH, 1.5)
	_check(p.z > -2.6, "Hecke am Vorplatz blockiert (z=%.2f)" % p.z, f)
	player.place(4.5, -2.0, EAST)
	p = await _walk(EAST, 2.6)
	_check(p.x > 9.0, "Heckenlücke → Parkplatz (x=%.2f)" % p.x, f)
	player.place(15.6, -2.0, SOUTH)
	p = await _walk(SOUTH, 2.8)
	_check(p.z < -9.5, "Einfahrt → Gewerbestraße (z=%.2f, %s)" % [p.z, builder.street_near(p.x, p.z)], f)
	var bd: Dictionary = builder.city.buildings[0]
	var r: Dictionary = bd.rect
	player.place((float(r.minX) + float(r.maxX)) / 2.0, float(r.minZ) - 2.0, NORTH)
	p = await _walk(NORTH, 1.5)
	_check(p.z < float(r.minZ), "Stadtgebäude %s blockiert" % bd.id, f)
	player.place(300.0, 50.0, NORTH)
	await _frames(30)
	_check(player.global_position.y > -0.2 and player.is_on_floor(), "Boden trägt (y=%.2f)" % player.global_position.y, f)
	# --- Tragen: Karton in der Werkstatt aufheben, tragen, ablegen
	var box: Carriable = builder.carriables[0]
	var start := box.global_position
	t = await _press_e_at(start.x, start.z + 1.2, SOUTH)
	_check(player.carried == box, "Karton aufgehoben (%s)" % box.label, f)
	p = await _walk(EAST, 1.0)
	player.interact()
	await _frames(30)
	_check(player.carried == null and box.global_position.distance_to(start) > 2.0 and box.global_position.y < 0.6, "Karton getragen und abgelegt (%.1f m weiter)" % box.global_position.distance_to(start), f)
	# --- Fahrzeuge aus dem Spielstand (Kern oder Testdaten)
	var fleet: Array = CoreClient.state.get("fleet", {}).get("vehicles", [])
	if fleet.is_empty():
		fleet = [
			{"id": "veh-t1", "type": "transporter", "plate": "K-NX 107", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0},
			{"id": "veh-t2", "type": "it-transporter", "plate": "K-NX 114", "at": "baeckerei-schmitz", "x": 0, "z": 0, "heading": 0},
		]
	sync_fleet(fleet)
	await _frames(60)
	_check(vehicles.size() == fleet.size(), "Fuhrpark: %d Fahrzeug(e) erscheinen" % vehicles.size(), f)
	var first: CompanyVehicle = vehicles[str(fleet[0].id)]
	if str(fleet[0].get("at", "office")) == "office":
		_check(Vector2(first.global_position.x - float(fleet[0].x), first.global_position.z - float(fleet[0].z)).length() < 0.6, "Fahrzeug auf seinem Firmenstellplatz (%.1f, %.1f)" % [first.global_position.x, first.global_position.z], f)
	for v in fleet:
		if str(v.get("at", "office")) != "office":
			var car: CompanyVehicle = vehicles[str(v.id)]
			var near := false
			for plot in builder.city.plots:
				if plot.customerId == v.at:
					near = Vector2(car.global_position.x - float(plot.parking[0].x), car.global_position.z - float(plot.parking[0].z)).length() < 1.0
			_check(near, "Fahrzeug beim Kunden %s auf dessen Stellplatz" % v.at, f)
	# einsteigen per E an der Fahrertür
	var door_pt := first.interact_point()
	var to_car := first.global_position - door_pt
	t = await _press_e_at(door_pt.x, door_pt.z, atan2(-to_car.x, -to_car.z))
	_check(driving == first and not player.active, "Einsteigen mit E (%s)" % first.plate, f)
	if driving:
		# Fahrtest auf der Gewerbestraße (Richtung Osten)
		driving.place(30.0, -12.0, -PI / 2.0)
		await _frames(30)
		var s0 := driving.global_position
		await _drive(1.0, 0.0, 3.0)
		var dist := driving.global_position.distance_to(s0)
		var kmh := driving.speed_kmh()
		_check(dist > 12.0 and kmh > 20.0, "Gas: %.0f m in 3 s, %.0f km/h" % [dist, kmh], f)
		var h0 := driving.heading()
		await _drive(0.6, -1.0, 1.5)
		var turned := rad_to_deg(absf(wrapf(driving.heading() - h0, -PI, PI)))
		_check(turned > 15.0, "Lenken links: %.0f° gedreht" % turned, f)
		# S: erst bis zum Stillstand bremsen, bei gehaltener Taste dann rückwärts
		driving.place(30.0, -12.0, -PI / 2.0)
		await _frames(20)
		await _drive(1.0, 0.0, 2.5)
		var v0 := driving.speed_kmh()
		driving.use_override = true
		driving.throttle_override = -1.0
		driving.steer_override = 0.0
		var min_kmh := INF
		var stop_t := -1.0
		for k in int(2.5 * Engine.physics_ticks_per_second):
			await get_tree().physics_frame
			var v := driving.speed_kmh()
			if v < min_kmh:
				min_kmh = v
			if stop_t < 0.0 and v < 2.0:
				stop_t = float(k) / Engine.physics_ticks_per_second
		_check(v0 > 35.0 and stop_t > 0.3 and stop_t < 2.0, "Bremsen von %.0f km/h bis zum Stillstand in %.1f s" % [v0, stop_t], f)
		var back := driving.linear_velocity.dot(driving.global_transform.basis.z) * 3.6
		_check(back < -5.0 and back > -16.0, "Rückwärts nach dem Halt: %.0f km/h" % back, f)
		await _drive(0.0, 0.0, 1.5)
		driving.use_override = false
		var car := driving
		exit_vehicle()
		await _frames(5)
		var gap := Vector2(player.global_position.x - car.global_position.x, player.global_position.z - car.global_position.z).length()
		_check(player.active and driving == null and gap > float(car.def.width) / 2.0 and gap < 4.5, "Aussteigen neben dem Fahrzeug (%.1f m)" % gap, f)
		if CoreClient.online:
			await get_tree().create_timer(0.6).timeout
			var saved: Dictionary = {}
			for v in CoreClient.state.get("fleet", {}).get("vehicles", []):
				if str(v.id) == car.vehicle_id:
					saved = v
			_check(not saved.is_empty() and Vector2(float(saved.x) - car.global_position.x, float(saved.z) - car.global_position.z).length() < 0.5, "Parkposition im Kern gespeichert (%s)" % str(saved.get("x", "?")), f)
	player.use_override = false
	print("WORLDTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Verkehrsprüfung
## Rechnet den Verkehr synchron durch (ohne auf Bilder zu warten) und prüft Überschneidungen, Rotlichtverstöße,
## Stillstand sowie das Verhalten vor Hindernissen.
func _traffictest() -> void:
	var f: Array[String] = []
	await _frames(2)
	traffic.set_physics_process(false)
	player.place(300.0, 50.0, 0.0)  # Figur weit weg (im Blockinneren)
	var dt := 1.0 / 30.0
	var overlaps := 0
	var worst_pair := ""
	var t0 := Time.get_ticks_msec()
	var max_stop := 0.0
	var steps := int(600.0 / dt)
	for i in steps:
		traffic.step(dt)
		if i % 3 == 0:
			for a in traffic.cars.size():
				var ca: Traffic.Car = traffic.cars[a]
				max_stop = maxf(max_stop, ca.stopped_for)
				for b in range(a + 1, traffic.cars.size()):
					var cb: Traffic.Car = traffic.cars[b]
					if Traffic.overlap(ca.pos, ca.dir, cb.pos, cb.dir):
						overlaps += 1
						if worst_pair == "":
							worst_pair = "%s/%s bei %.0f s (%.1f, %.1f)" % [ca.seg.id, cb.seg.id, traffic.time, ca.pos.x, ca.pos.y]
	var ms := Time.get_ticks_msec() - t0
	var min_dist := INF
	var sum := 0.0
	for c in traffic.cars:
		min_dist = minf(min_dist, c.traveled)
		sum += c.traveled
	var avg_kmh := sum / traffic.cars.size() / 600.0 * 3.6
	print("TRAFFIC %d Fahrzeuge, 600 s Spielzeit in %d ms gerechnet (%.2f ms je Schritt)" % [traffic.cars.size(), ms, float(ms) / steps])
	_check(overlaps == 0, "keine Überschneidungen (%d%s)" % [overlaps, (": " + worst_pair) if worst_pair != "" else ""], f)
	_check(traffic.red_violations == 0, "keine Rotlichtverstöße (%d)" % traffic.red_violations, f)
	_check(min_dist > 500.0, "jedes Fahrzeug kommt voran (mind. %.0f m in 10 min)" % min_dist, f)
	_check(avg_kmh > 15.0 and avg_kmh < 50.0, "Durchschnittstempo %.0f km/h (Ampeln, Kurven)" % avg_kmh, f)
	var worst_car: Traffic.Car = traffic.cars[0]
	for c in traffic.cars:
		if c.max_wait > worst_car.max_wait:
			worst_car = c
	_check(max_stop < 90.0, "kein Stillstand > 90 s (längster %.0f s an %s)" % [worst_car.max_wait, worst_car.max_wait_at], f)

	# Hindernis Fußgänger mitten auf der Spur: Fahrzeug hält an oder weicht aus – berührt ihn nie
	var car: Traffic.Car = null
	for c in traffic.cars:
		if c.seg.is_lane and c.s < c.seg.length - 70.0 and c.s > 5.0:
			car = c
			break
	if car:
		for other in traffic.cars:
			if other != car:
				other.seg.cars.erase(other)
				other.seg.occupants.erase(other)
				other.seg = traffic.lanes.values()[0] if other.seg != traffic.lanes.values()[0] else traffic.lanes.values()[1]
				other.s = -1000.0  # aus dem Weg (nicht auf der Strecke des Testfahrzeugs)
		var ped := car.seg.point(car.s + 30.0)
		var obstacles := [{"pos": ped, "r": 0.45}]
		traffic.obstacle_provider = func() -> Array: return obstacles
		var closest := INF
		var passed := false
		var lane0 := car.seg
		var s_ped := car.s + 30.0
		for i in int(30.0 / dt):
			traffic.step(dt)
			var edge := car.pos.distance_to(ped) - 0.45
			closest = minf(closest, edge)
			if car.seg != lane0 or car.s > s_ped + CompanyVehicle.MAX_SPEED:
				passed = true
		_check(closest > 1.0, "Fußgänger nie berührt (Abstand mind. %.1f m)" % closest, f)
		_check(passed, "Fahrzeug weicht aus und fährt weiter", f)
		# Abgestellter Firmenwagen am rechten Fahrbahnrand: vorbeifahren ohne Berührung
		var lane: Traffic.Seg = car.seg if car.seg.is_lane else car.seg.to_lane
		car.seg.cars.erase(car)
		car.seg.occupants.erase(car)
		car.seg = lane
		car.s = 10.0
		car.v = 10.0
		car.committed = false
		car.leaving = null
		car.next = lane.outs[0]
		lane.cars.append(car)
		var park_s := 45.0
		var pc := lane.point(park_s)
		var pt := lane.tangent(park_s)
		var pr := Vector2(-pt.y, pt.x)
		var parked_center := pc + pr * 1.0  # Rand der Spur (Richtung Bordstein)
		obstacles = []
		for k in [-1.6, 0.0, 1.6]:
			obstacles.append({"pos": parked_center + pt * k, "r": 1.1})
		traffic.obstacle_provider = func() -> Array: return obstacles
		var hit := false
		passed = false
		for i in int(30.0 / dt):
			traffic.step(dt)
			for o in obstacles:
				if car.pos.distance_to(o.pos) < o.r + Traffic.CAR_W / 2.0 - 0.15:
					hit = true
			if car.seg != lane or car.s > park_s + 8.0:
				passed = true
		_check(not hit, "abgestelltes Fahrzeug nicht berührt", f)
		_check(passed, "am abgestellten Fahrzeug vorbeigefahren", f)
	print("TRAFFICTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Leistungsmessung
func _benchmark(shot_dir: String) -> void:
	_testing = true
	var views := [
		{"name": "empfang", "pos": Vector3(7.5, 1.65, 1.2), "yaw": PI * 0.78, "pitch": -0.08},
		{"name": "flur", "pos": Vector3(1.0, 1.65, 8.25), "yaw": -PI / 2.0, "pitch": -0.05},
		{"name": "eingang", "pos": Vector3(9.0, 1.65, -9.0), "yaw": PI * 0.85, "pitch": 0.05},
		{"name": "parkplatz", "pos": Vector3(26.0, 4.0, -12.0), "yaw": PI * 1.2, "pitch": -0.25},
		{"name": "strasse", "pos": Vector3(150.0, 1.65, -18.0), "yaw": -PI / 2.0, "pitch": 0.0},
		{"name": "kreuzung", "pos": Vector3(185.0, 1.65, -132.0), "yaw": PI * 0.75, "pitch": 0.02},
		{"name": "ueberblick", "pos": Vector3(-110.0, 110.0, -320.0), "yaw": PI * 1.25, "pitch": -0.42},
	]
	if CoreClient.state.get("fleet", {}).get("vehicles", []).is_empty():
		sync_fleet([{"id": "veh-b1", "type": "transporter", "plate": "K-NX 107", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0}, {"id": "veh-b2", "type": "servicewagen", "plate": "K-NX 114", "at": "office", "x": 18.6, "z": -1.9, "heading": -PI / 2.0}])
	if shot_dir != "":
		DirAccess.make_dir_recursive_absolute(shot_dir)
	for v in views:
		player.set_view(v.pos, v.yaw, v.pitch)
		for i in 45:
			await get_tree().process_frame
		var frames := 0
		var t0 := Time.get_ticks_usec()
		var draws := 0.0
		var prims := 0.0
		var worst := 0.0
		var last := t0
		while Time.get_ticks_usec() - t0 < 2_000_000:
			await get_tree().process_frame
			var now := Time.get_ticks_usec()
			worst = maxf(worst, float(now - last) / 1000.0)
			last = now
			frames += 1
			draws = maxf(draws, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
			prims = maxf(prims, Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME))
		var fps := frames / (float(Time.get_ticks_usec() - t0) / 1_000_000.0)
		# Mehr Bilder als die Bildwiederholrate bei aktivem VSync = Fenster verdeckt/minimiert (nichts gezeichnet)
		var valid := fps <= DisplayServer.screen_get_refresh_rate() + 5.0 or DisplayServer.window_get_vsync_mode() == DisplayServer.VSYNC_DISABLED
		var res := {"view": v.name, "fps": snappedf(fps, 0.1), "worst_ms": snappedf(worst, 0.1), "draw_calls": int(draws), "triangles": int(prims), "valid": valid}
		print("BENCH %s" % JSON.stringify(res))
		if shot_dir != "":
			get_viewport().get_texture().get_image().save_png(shot_dir.path_join("%s.png" % v.name))
	# Third-Person-Ansicht: Figur vor dem Eingang, Fahrzeug fahrend
	if shot_dir != "":
		player.set_flying(false)
		player.place(8.0, -5.5, PI * 0.8)
		player.view_pitch = -0.2
		for i in 60:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(shot_dir.path_join("figur.png"))
		var car: CompanyVehicle = vehicles.values()[0]
		enter_vehicle(car)
		car.place(40.0, -12.0, -PI / 2.0)
		car.use_override = true
		car.throttle_override = 0.6
		for i in 150:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(shot_dir.path_join("fahrt.png"))
	var mem := Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
	print("BENCH {\"adapter\":\"%s\",\"build_ms\":%d,\"video_mem_mb\":%.0f,\"static_mem_mb\":%.0f}" % [RenderingServer.get_video_adapter_name(), builder.stats.build_ms, mem, OS.get_static_memory_usage() / 1048576.0])
	get_tree().quit(0)
