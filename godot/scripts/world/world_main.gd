extends Node3D
## Hauptszene der Godot-Welt (Phase 4): baut Firmengebäude, Firmengelände und Stadt aus res://data/world.json,
## setzt die Testfigur an den Firmeneingang und verbindet sich mit dem Spielkern (Uhr, Position, Ausbauflächen).
##
## Startparameter (nach „--“):
##   --worldtest            automatische Begehbarkeitsprüfung (auch headless), Ausgabe „WORLDTEST …“, Ende mit Code
##   --benchmark[=ORDNER]   Leistungsmessung an festen Blickpunkten, optional Bildschirmfotos in ORDNER

var builder := WorldBuilder.new()
var env: Environment
## Grafikstufe: low | medium | high (Startparameter --gfx=…; Standard medium). Ausbau zu Einstellungen in Phase 10.
var quality := "medium"
var walker: Walker
var sun: DirectionalLight3D
var _hud: Label
var _help: Label
var _pose_acc := 0.0
var _hud_acc := 0.0


func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--gfx="):
			quality = a.get_slice("=", 1)
	_environment()
	builder.build(self)
	_apply_quality()
	walker = Walker.new()
	add_child(walker)
	var sp: Dictionary = builder.building.grounds.spawn
	walker.place(sp.x, sp.z, sp.yaw)
	walker.camera.current = true
	_build_hud()
	print("[Welt] aufgebaut in %d ms · %d Meshes · %d Kollisionsformen · %d Beschriftungen · %d Lichter · %d Instanzen (Bäume/Laternen)" % [builder.stats.build_ms, builder.stats.meshes, builder.stats.shapes, builder.stats.labels, builder.stats.lights, builder.stats.multimesh_instances])

	CoreClient.state_changed.connect(_on_state_changed)
	CoreClient.connected.connect(_on_connected)
	_on_state_changed(["expansion"])

	var args := OS.get_cmdline_user_args()
	if "--worldtest" in args:
		_worldtest()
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
	_help.text = "Klick: Steuerung · WASD/Umschalt/Leertaste · F Flugmodus (E/Q hoch/runter) · Esc Maus frei"
	box.add_child(_help)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _process(delta: float) -> void:
	# Spieluhr des Kerns läuft, solange gespielt wird (Maus gefangen)
	CoreClient.set_clock_running(Input.mouse_mode == Input.MOUSE_MODE_CAPTURED)
	_pose_acc += delta
	if _pose_acc >= 0.5 and CoreClient.online:
		_pose_acc = 0.0
		CoreClient.send_pose(walker.global_position, walker.rotation.y)
	_hud_acc += delta
	if _hud_acc >= 0.25:
		_hud_acc = 0.0
		_update_hud()


func _update_hud() -> void:
	var p := walker.global_position
	var place := builder.room_at(p.x, p.z)
	if place == "":
		var street := builder.street_near(p.x, p.z)
		place = street if street != "" else "Stadt"
	var core := "Kern: nicht verbunden"
	if CoreClient.online:
		var c: Dictionary = CoreClient.clock
		core = "%s · Tag %d, %s Uhr%s" % [CoreClient.format_money(float(CoreClient.state.get("company", {}).get("money", 0.0))), int(c.get("day", 1)), CoreClient.format_clock(int(c.get("minute", 0))), "" if c.get("running", false) else " (Uhr steht)"]
	_hud.text = "%s\n%s · x %.1f  z %.1f%s\n%d FPS · %d Draw Calls · %s Dreiecke" % [
		core, place, p.x, p.z, "  [Flug]" if walker.flying else "",
		Engine.get_frames_per_second(),
		int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)),
		_fmt_k(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)),
	]


static func _fmt_k(v: float) -> String:
	return "%.0fk" % (v / 1000.0) if v >= 1000.0 else "%d" % int(v)


func _on_connected() -> void:
	# Gespeicherte Position aus dem Kern übernehmen (nur Positionen der Godot-Welt)
	var pl: Variant = CoreClient.player
	if pl is Dictionary and pl.get("world", "") == "godot" and pl.get("position") is Array:
		var pos: Array = pl.position
		walker.place(float(pos[0]), float(pos[2]), float(pl.get("rotation", 0.0)))
	_on_state_changed(["expansion"])


func _on_state_changed(keys: Array) -> void:
	if keys.has("expansion"):
		var rooms: Array = CoreClient.state.get("expansion", {}).get("rooms", [])
		builder.set_leased(rooms)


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


## ---------------------------------------------------------------- Begehbarkeitstest
func _walk(yaw: float, seconds: float) -> Vector3:
	walker.rotation.y = yaw
	walker.use_override = true
	walker.input_override = Vector2(0, 1)
	for i in int(seconds * Engine.physics_ticks_per_second):
		await get_tree().physics_frame
	walker.input_override = Vector2.ZERO
	await get_tree().physics_frame
	return walker.global_position


func _check(ok: bool, text: String, failures: Array[String]) -> void:
	print("WORLDTEST %s %s" % ["ok   " if ok else "FEHLER", text])
	if not ok:
		failures.append(text)


func _worldtest() -> void:
	var f: Array[String] = []
	await get_tree().physics_frame
	await get_tree().physics_frame
	const NORTH := PI
	const SOUTH := 0.0
	const EAST := -PI / 2.0
	const WEST := PI / 2.0
	# 1. Durch den Haupteingang hinein (Empfang → Durchgang Flur → Glaswand Hauptbüro hält an)
	walker.place(4.5, -1.6, NORTH)
	var p := await _walk(NORTH, 2.5)
	_check(p.z > 1.0 and p.z < 9.5 and builder.room_at(p.x, p.z) != "", "Eingang begehbar, Glaswand stoppt (z=%.2f, %s)" % [p.z, builder.room_at(p.x, p.z)], f)
	# 2. Außenwand hält (Empfang nach Westen)
	walker.place(1.2, 3.5, WEST)
	p = await _walk(WEST, 1.5)
	_check(p.x > 0.2 and p.x < 0.8, "Außenwand West blockiert (x=%.2f)" % p.x, f)
	# 3. Fenster hält (Empfang nach Süden durch das Fenster bei x=1.7)
	walker.place(1.7, 2.0, SOUTH)
	p = await _walk(SOUTH, 1.5)
	_check(p.z > 0.2, "Fenster blockiert (z=%.2f)" % p.z, f)
	# 4. Ausbaufläche: Tür zum Anbau geschlossen, nach Anmietung offen
	builder.set_leased([])
	walker.place(22.5, 8.25, EAST)
	p = await _walk(EAST, 2.0)
	_check(p.x < 24.0, "Anbau ohne Anmietung gesperrt (x=%.2f)" % p.x, f)
	builder.set_leased(["annex"])
	await get_tree().physics_frame
	p = await _walk(EAST, 2.0)
	_check(p.x > 25.0 and builder.room_at(p.x, p.z) == "Flur Anbau", "Anbau nach Anmietung begehbar (x=%.2f, %s)" % [p.x, builder.room_at(p.x, p.z)], f)
	_on_state_changed(["expansion"])
	# 5. Vorplatz: Hecke im Süden hält, Lücke nach Osten führt zum Parkplatz, Einfahrt zur Straße
	walker.place(4.5, -2.0, SOUTH)
	p = await _walk(SOUTH, 1.5)
	_check(p.z > -2.6, "Hecke am Vorplatz blockiert (z=%.2f)" % p.z, f)
	walker.place(4.5, -2.0, EAST)
	p = await _walk(EAST, 2.6)
	_check(p.x > 13.6 and p.x < 17.6, "Heckenlücke → Parkplatz (x=%.2f)" % p.x, f)
	p = await _walk(SOUTH, 2.5)
	_check(p.z < -9.5, "Einfahrt → Gewerbestraße (z=%.2f, %s)" % [p.z, builder.street_near(p.x, p.z)], f)
	# 6. Stadtgebäude blockiert (vor die Front eines Gebäudes stellen und hineinlaufen)
	var bd: Dictionary = builder.city.buildings[0]
	var r: Dictionary = bd.rect
	var cx := (float(r.minX) + float(r.maxX)) / 2.0
	var cz := (float(r.minZ) + float(r.maxZ)) / 2.0
	walker.place(cx, float(r.minZ) - 2.0, NORTH)
	p = await _walk(NORTH, 1.5)
	_check(p.z < float(r.minZ), "Gebäude %s blockiert (z=%.2f < %.2f)" % [bd.id, p.z, float(r.minZ)], f)
	# 7. Kundengrundstück: vom Stellplatz zum Eingang, Fassade hält
	var plot: Dictionary = builder.city.plots[0]
	var ps: Dictionary = plot.parking[0]
	walker.place(ps.x, ps.z, atan2(-float(ps.dirX), -float(ps.dirZ)))
	p = await _walk(atan2(-float(ps.dirX), -float(ps.dirZ)), 3.0)
	var br: Dictionary = plot.building.rect
	var inside := p.x > float(br.minX) and p.x < float(br.maxX) and p.z > float(br.minZ) and p.z < float(br.maxZ)
	_check(not inside, "Kundengebäude %s: Fassade blockiert" % plot.name, f)
	# 8. Kein Durchfallen: Boden überall
	walker.place(300.0, 50.0, NORTH)
	for i in 30:
		await get_tree().physics_frame
	_check(walker.global_position.y > -0.2 and walker.is_on_floor(), "Boden trägt (y=%.2f)" % walker.global_position.y, f)
	walker.use_override = false
	print("WORLDTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Leistungsmessung
func _benchmark(shot_dir: String) -> void:
	var views := [
		{"name": "empfang", "pos": Vector3(7.5, 1.65, 1.2), "yaw": PI * 0.78, "pitch": -0.08},
		{"name": "flur", "pos": Vector3(1.0, 1.65, 8.25), "yaw": -PI / 2.0, "pitch": -0.05},
		{"name": "eingang", "pos": Vector3(9.0, 1.65, -9.0), "yaw": PI * 0.85, "pitch": 0.05},
		{"name": "parkplatz", "pos": Vector3(26.0, 4.0, -12.0), "yaw": PI * 1.2, "pitch": -0.25},
		{"name": "strasse", "pos": Vector3(150.0, 1.65, -18.0), "yaw": -PI / 2.0, "pitch": 0.0},
		{"name": "kreuzung", "pos": Vector3(185.0, 1.65, -132.0), "yaw": PI * 0.75, "pitch": 0.02},
		{"name": "ueberblick", "pos": Vector3(-110.0, 110.0, -320.0), "yaw": PI * 1.25, "pitch": -0.42},
	]
	if shot_dir != "":
		DirAccess.make_dir_recursive_absolute(shot_dir)
	walker.set_flying(true)
	var results := []
	for v in views:
		walker.global_position = v.pos - Vector3(0, Walker.EYE, 0)
		walker.rotation.y = v.yaw
		walker.camera.rotation.x = v.pitch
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
		results.append(res)
		print("BENCH %s" % JSON.stringify(res))
		if shot_dir != "":
			var img := get_viewport().get_texture().get_image()
			img.save_png(shot_dir.path_join("%s.png" % v.name))
	var mem := Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
	print("BENCH {\"adapter\":\"%s\",\"build_ms\":%d,\"video_mem_mb\":%.0f,\"static_mem_mb\":%.0f}" % [RenderingServer.get_video_adapter_name(), builder.stats.build_ms, mem, OS.get_static_memory_usage() / 1048576.0])
	get_tree().quit(0)
