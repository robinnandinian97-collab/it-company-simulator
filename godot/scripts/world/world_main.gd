extends Node3D
## Hauptszene der Godot-Welt: baut Firmengebäude, Firmengelände und Stadt aus res://data/world.json (Phase 4),
## steuert die Third-Person-Figur, Türen, tragbare Kartons und die Firmenfahrzeuge (Phase 5) und verbindet sich mit
## dem Spielkern: Uhr, Spielerposition, Ausbauflächen (Türen), Fuhrpark (Fahrzeuge, Parkposition).
##
## Startparameter (nach „--“):
##   --worldtest            automatische Prüfung (auch headless): Begehbarkeit, Türen, Tragen, Fahrzeuge
##   --gpstest              GPS und Fahrten (Phase 7): Route, Neuberechnung, Autopilot fährt zum Kunden und zurück
##   --visittest            Kundenbesuch (Phase 8): parken, aussteigen, zur Tür, klingeln, Dialog, Auftrag starten
##   --workshoptest         Mobile Werkstatt (Phase 9): Gerät holen, Laderaum, Arbeitsbank, Reparatur, Rückgabe, Bericht
##   --traffictest          automatische Verkehrsprüfung (Phase 6): 10 Minuten Verkehr in Sekunden durchgerechnet
##   --traffic-seed=N       Startbelegung des Verkehrs (Tests mit verschiedenen Verteilungen)
##   --gfxtest              Grafik (Phase 10): Voreinstellungen, Tag/Nacht, Speichern der Einstellungen
##   --uitest               Oberfläche (G5a): HUD, Meldungen, Pause/Einstellungen/Hauptmenü, Inventar, Stadtplan, Konsole
##   --uishots=ORDNER       Bilder der Oberfläche
##   --direkt               ohne Hauptmenü sofort ins Spiel
##   --dev                  DEV-Konsole (F8) auch ohne DEV-Kern (nur lokale Befehle)
##   --cartest              Fahrzeuge (G7): Modelle, Detailstufen, Federung/Bremslicht, Firmenwagen, Fahrersitz (V)
##   --carshots=ORDNER      Bilder Fahrzeuge (Firmenparkplatz, Verkehr, Parkende, Fahrt Verfolger/Cockpit)
##   --citytest             Stadt (G6): Fassaden-Bausatz, LOD, Schaufenster, Straßenmöbel, Kollision, Nacht
##   --cityshots=ORDNER     Bilder Stadt/Straßenraum (G6); Vergleich: --fassaden=alt --strassenraum=aus
##   --vegtest              Vegetation (G6a): Bestand, Arten, LOD, Kollision, Qualitätsstufen, keine Grundkörper
##   --vegshots=ORDNER      Bildschirmfotos der Vegetation an festen Blickpunkten (Vorher/Nachher-Vergleich)
##   --traffic=N            Anzahl KI-Fahrzeuge (Standard je Grafikstufe: 25/50/70/90; 0 = aus)
##   --benchmark[=ORDNER]   Leistungsmessung an festen Blickpunkten, optional Bildschirmfotos in ORDNER
##   --gfx=low|medium|high|ultra  Grafik-Voreinstellung (überschreibt user://grafik.cfg)
##   --time=HH:MM           feste Tageszeit (Screenshots, Nachttest)

var builder := WorldBuilder.new()
var env: Environment
## Phase 10: Grafikeinstellungen, Atmosphäre/Tageszeit, Grafikmenü (F10)
var gfx := GraphicsSettings.new()
var atmosphere: Atmosphere
var graphics_menu: GraphicsMenu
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
## G8: Passanten (Gehwege) und Personal/Besucher im Firmengebäude
var pedestrians: Pedestrians
var office_people: OfficePeople
## G9: Wohnsiedlung „Rosenhang“
var residential: Residential
var residents: Residents
## G9c: Keller
var keller: Keller
## G9d: Einbruch in Wohnungen
var break_in: HomeBreakIn
## G9e: Nachteinbrüche in Kundengebäude
var night_ops: NightOps
## G4b: Anbau-Ausstattung nach Spielstand (nur mit Export des Hauptspiels)
var annex: Annex
## G5b: NexOS am Arbeitsplatz-PC
var nexos: NexOS
## G5c: Firmenmenü (Tab)
var company_menu: CompanyMenu
## G5d: Werkzeugfenster aus dem Hauptspiel (Server-Manager …)
var tool_panel: ToolPanel
## G5e: Charakter-Editor (Pausemenü)
var avatar_editor: AvatarEditor
## GPS, Minikarte, Abfahrt/Ankunft (Phase 7)
var nav: Navigation
## Schnellzugriff, Lampe, abgelegte Gegenstände (G3)
var hand: HandItems
## Fadenkreuz der Ich-Perspektive (G3)
var _crosshair: Control
## Kundenbesuche (Phase 8): Haustür/Klingel/Kundenfigur je Kunde, Kundendialog
var sites := {}                ## Kunden-ID → CustomerSite
var visit_dialog: VisitDialog
var office: OfficeStations   ## G12: Bedienpunkte im Büro (Info-Fenster aus dem Kern)
var bench_pc: PcModel        ## G12: PC im Aufbau auf dem Montageplatz der Werkstatt (wie im Hauptspiel)
var _visit_site: CustomerSite = null
## Kernaufrufe ohne Kern (Tests): Callable(fn: String, args: Array) -> Dictionary {ok, value, error}
var fake_core: Callable
var core_calls: Array = []     ## Protokoll der Kernaufrufe der Besuche (Tests)
## Mobile Werkstatt (Phase 9): ein Laderaum für alle Werkstattfahrzeuge, Reparaturfenster, getragenes Kundengerät
var workshop: VanWorkshop
var bench_panel: WorkbenchPanel
var workshop_vehicle: CompanyVehicle = null
var device_item: DeviceItem = null
## Fahrzeug-ID → {ticket, type}: Gerät auf der Arbeitsbank dieses Fahrzeugs
var bench_devices := {}
var _ui: CanvasLayer
## G5a: Oberfläche – HUD, Menüs, Inventarfenster, DEV-Konsole
var hud: GameHud
var menu: GameMenu
var inventory_ui: InventoryWindow
var dev_console: DevConsole
var _missions: Array = []
var _visitor_acc := 10.0
## Test oder Messung (keine Dateien des Spielers lesen/schreiben, kein Hauptmenü)
var _automated := false
## G6: aktueller Nachtwert der Fenster/Schaufenster (0 Tag … 1 Nacht)
var city_night := 0.0
var _prompt: Label
var _pose_acc := 0.0
var _hud_acc := 0.0
var _testing := false


func _ready() -> void:
	# Grafikeinstellungen (Phase 10): gespeichert je PC; Tests/Leistungsmessung ohne Datei, --gfx=… überschreibt
	var args0 := OS.get_cmdline_user_args()
	_automated = Array(args0).any(func(a: String) -> bool: return a.ends_with("test") or a.begins_with("--benchmark") or a == "--benchprofile" or a.begins_with("--vegshots") or a.begins_with("--uishots") or a.begins_with("--cityshots") or a.begins_with("--carshots") or a.begins_with("--peopleshots") or a.begins_with("--resshots") or a.begins_with("--kellershots") or a.begins_with("--homebreakshots") or a.begins_with("--nightshots") or a.begins_with("--annexshots"))
	var automated := _automated
	if not automated:
		gfx.load_file()
	for a in args0:
		if a.begins_with("--gfx="):
			gfx.apply_preset(a.get_slice("=", 1))
		elif a == "--pbr=aus":
			# Vergleichsbilder ohne Materialbibliothek (prozedurale Texturen wie vor G2)
			MaterialLibrary.enabled = false
		elif a.begins_with("--vsync="):
			# Leistungsmessung ohne Bildratenbremse: --vsync=aus (Anzeige-Option, ändert die Voreinstellung nicht)
			gfx.set_option("vsync", a.get_slice("=", 1))
	quality = gfx.preset
	builder.build(self)
	residential = Residential.new()
	add_child(residential)
	residential.setup(builder.body)
	residential.core_call = core_call
	residents = Residents.new()
	add_child(residents)
	residents.setup(residential)
	residents.core_call = core_call
	residential.door_message.connect(func(title: String, text: String) -> void: hud_toast(text, "info", title))
	atmosphere = Atmosphere.new()
	atmosphere.name = "Atmosphaere"
	add_child(atmosphere)
	atmosphere.setup(self, builder.kit, gfx, builder.lamp_heads)
	env = atmosphere.env
	sun = atmosphere.sun
	atmosphere.night_changed.connect(_on_night_changed)
	atmosphere.camera_provider = func() -> Vector3: return get_viewport().get_camera_3d().global_position if get_viewport().get_camera_3d() else Vector3.ZERO
	player = Player.new()
	add_child(player)
	player.add_to_group("door_sensor")
	player.interact_requested.connect(_on_interact)
	var sp: Dictionary = builder.building.grounds.spawn
	player.place(sp.x, sp.z, sp.yaw)
	residential.player_provider = func() -> Vector3: return get_viewport().get_camera_3d().global_position if get_viewport().get_camera_3d() else player.global_position
	residents.player_provider = residential.player_provider
	keller = Keller.new()
	add_child(keller)
	keller.setup(builder.body, player)
	keller.core_call = core_call
	keller.message.connect(func(title: String, text: String) -> void: hud_toast(text, "info", title))
	keller.open_ui.connect(func(tab: String) -> void: open_tool("keller", [tab]))
	player.camera.current = true
	_build_hud()
	break_in = HomeBreakIn.new()
	add_child(break_in)
	break_in.setup(self, residential, residents, _ui)
	residential.lights_changed.connect(func() -> void: break_in.set_gate(residential.can_plan, residential.tilted))
	break_in.panel.visibility_changed.connect(_ui_changed)
	night_ops = NightOps.new()
	add_child(night_ops)
	night_ops.setup(self, _ui, builder.body)
	_computer_points()
	if builder.use_export and Annex.available():
		annex = Annex.new()
		builder.root.add_child(annex)
		annex.setup(self, builder.body)
		annex.apply(CoreClient.state)
		player.dropped.connect(func(c: Carriable) -> void: annex.crate_dropped(c))
	_setup_traffic()
	_setup_people()
	nav = Navigation.new()
	nav.name = "Navigation"
	add_child(nav)
	nav.setup(self, builder)
	nav.refresh(CoreClient.state)
	_setup_visits()
	hand = HandItems.new()
	hand.name = "Inventar"
	add_child(hand)
	hand.setup(self, player, _ui)
	apply_graphics()
	graphics_menu = GraphicsMenu.new()
	graphics_menu.settings = gfx
	# eigene Ebene über HUD und Karte (Navigation liegt auf Ebene 2)
	var menu_layer := CanvasLayer.new()
	menu_layer.name = "Menueebene"
	menu_layer.layer = 5
	add_child(menu_layer)
	menu_layer.add_child(graphics_menu)
	_build_windows(menu_layer)
	graphics_menu.changed.connect(func() -> void:
		gfx.save_file()
		apply_graphics())
	graphics_menu.closed.connect(func() -> void:
		if not menu.is_open():
			_ui_changed())
	print("[Welt] Einrichtung: %d Möbel/Geräte%s · %d Verdecker (Occlusion Culling) · Grafik: %s" % [builder.stats.furniture, (" (Stammgebäude aus dem Hauptspiel: %d Teile → %d Meshes, %d Lichter, %d Kollisionsflächen)" % [builder.company_interior.stats.parts, builder.company_interior.stats.meshes, builder.company_interior.stats.lights, builder.company_interior.stats.colliders]) if builder.company_interior else " (vereinfacht)", builder.stats.occluders, JSON.stringify(gfx.to_dict())])
	print("[Welt] Vegetation: %s" % builder.vegetation.summary())
	print("[Welt] aufgebaut in %d ms · %d Meshes · %d Kollisionsformen · %d Beschriftungen · %d Lichter · %d Instanzen (Laternen) · %d Türen" % [builder.stats.build_ms, builder.stats.meshes, builder.stats.shapes, builder.stats.labels, builder.stats.lights, builder.stats.multimesh_instances, builder.doors.size()])

	# G5a: Hauptmenü beim Start (nicht bei Tests/Messungen; --direkt startet sofort im Spiel)
	if not automated and not "--direkt" in args0:
		menu.open_main()
		_ui_changed()
	CoreClient.state_changed.connect(_on_state_changed)
	CoreClient.connected.connect(_on_connected)
	CoreClient.core_event.connect(_on_core_event)
	# G10: Schritte (Lautstärke wie im Hauptspiel: gehen 0,6, rennen 0,9)
	player.stepped.connect(func(running: bool) -> void: Sfx.play("step", 0.9 if running else 0.6))
	_on_state_changed(["expansion", "fleet", "playerInv", "settings"])

	var args := OS.get_cmdline_user_args()
	if "--worldtest" in args:
		_testing = true
		traffic.set_physics_process(false)  # Begehbarkeitstest ohne Verkehr (eigener Verkehrstest)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_worldtest()
	if "--visittest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_visittest()
	if "--workshoptest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_workshoptest()
	if "--gpstest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_gpstest()
	if "--traffictest" in args:
		_testing = true
		_traffictest()
	if "--inventorytest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_inventorytest()
	if "--playertest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_playertest()
	if "--gfxtest" in args:
		_testing = true
		_gfxtest()
	if "--cartest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_cartest()
	if "--citytest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_citytest()
	if "--avatartest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_avatartest()
	if "--pcbuildtest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_pcbuildtest()
	if "--netlabtest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_netlabtest()
	if "--kelleruitest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_kelleruitest()
	if "--servertest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_servertest()
	if "--officetest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_officetest()
	if "--companytest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_companytest()
	if "--nexostest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_nexostest()
	if "--uicoretest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_uicoretest()
	if "--uitest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_uitest()
	if "--vegtest" in args:
		_testing = true
		_vegtest()
	if "--annextest" in args:
		_testing = true
		_annextest()
	if "--audiotest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_audiotest()
	if "--nighttest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_nighttest()
	if "--homebreaktest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_homebreaktest()
	if "--kellertest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_kellertest()
	if "--residentstest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_residentstest()
	if "--restest" in args:
		_testing = true
		traffic.set_physics_process(false)
		for c in traffic.cars:
			c.body.position.y = -50.0
		_restest()
	if "--peopletest" in args:
		_testing = true
		traffic.set_physics_process(false)
		_peopletest()
	for a in args:
		if a.begins_with("--uishots"):
			_uishots(a.get_slice("=", 1) if "=" in a else "user://uishots")
		if a.begins_with("--annexshots"):
			_annexshots(a.get_slice("=", 1) if "=" in a else "user://annexshots")
		if a.begins_with("--nightshots"):
			_nightshots(a.get_slice("=", 1) if "=" in a else "user://nightshots")
		if a.begins_with("--homebreakshots"):
			_homebreakshots(a.get_slice("=", 1) if "=" in a else "user://homebreakshots")
		if a.begins_with("--kellershots"):
			_kellershots(a.get_slice("=", 1) if "=" in a else "user://kellershots")
		if a.begins_with("--resshots"):
			_resshots(a.get_slice("=", 1) if "=" in a else "user://resshots")
		if a.begins_with("--peopleshots"):
			_peopleshots(a.get_slice("=", 1) if "=" in a else "user://peopleshots")
		if a.begins_with("--carshots"):
			_carshots(a.get_slice("=", 1) if "=" in a else "user://carshots")
		if a.begins_with("--cityshots"):
			_vegshots(a.get_slice("=", 1) if "=" in a else "user://cityshots", CITY_VIEWS)
		if a.begins_with("--vegshots"):
			_vegshots(a.get_slice("=", 1) if "=" in a else "user://vegshots")
		if a == "--benchprofile":
			_benchprofile()
		if a.begins_with("--benchmark"):
			_benchmark(a.get_slice("=", 1) if "=" in a else "")


## Grafikeinstellungen anwenden (Phase 10): Atmosphäre/Effekte, Sichtweite, Oberflächenstruktur, Kameras
func apply_graphics() -> void:
	var cams: Array = [player.camera]
	for v in vehicles.values():
		cams.append((v as CompanyVehicle).chase)
	atmosphere.apply_graphics(get_viewport(), cams)
	builder.set_view_distance(gfx.view_distance())
	builder.kit.set_normal_maps(gfx.normal_maps())
	builder.vegetation.apply_quality(gfx.vegetation, gfx.view_distance(), gfx.normal_maps())
	# G7: Detailstufen der Fahrzeuge nach Sichtweite (Detailmodell / Fernmodell / Stellvertreter)
	if traffic and traffic.fleet:
		var dd: Array = {"niedrig": [25.0, 70.0], "mittel": [35.0, 100.0], "hoch": [45.0, 140.0], "ultra": [60.0, 200.0]}.get(gfx.sichtweite, [35.0, 100.0])
		traffic.fleet.set_distances(dd[0], dd[1])
	if pedestrians and not _people_fixed:
		pedestrians.set_count(gfx.passanten)
	quality = gfx.preset
	if "--nolights" in OS.get_cmdline_user_args():
		for n in find_children("*", "OmniLight3D", true, false):
			n.visible = false
	print("[Welt] Grafik: %s · Sichtweite %d m" % [gfx.preset, int(gfx.view_distance())])


## Nacht: Fahrzeuglichter (Firmenwagen und Verkehr)
func _on_night_changed(n: float) -> void:
	if residential and residential.ok:
		residential.night = n
		residential.refresh_lights()
	# G6: Fenster mit Raumtiefe, Schaufenster – nachts Licht in einem Teil der Räume
	RenderingServer.global_shader_parameter_set(&"city_night", n)
	city_night = n
	for v in vehicles.values():
		(v as CompanyVehicle).set_night(n)
	if traffic:
		traffic.set_night(n)


func _build_hud() -> void:
	var ui := CanvasLayer.new()
	add_child(ui)
	_ui = ui
	hud = GameHud.new()
	hud.name = "HUD"
	ui.add_child(hud)
	var mf: Variant = Vegetation._load_json("res://data/missions.json").get("missions", [])
	_missions = mf if mf is Array else []
	# Bedienhinweis unten in der Mitte (E – Tür öffnen …)
	_prompt = Label.new()
	_prompt.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_prompt.position.y -= 90
	_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt.add_theme_font_size_override("font_size", 22)
	_prompt.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.8))
	_prompt.add_theme_constant_override("outline_size", 8)
	ui.add_child(_prompt)
	# Fadenkreuz (Ich-Perspektive): kleiner Punkt mit dunklem Rand in der Bildmitte
	_crosshair = Control.new()
	_crosshair.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	_crosshair.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var dot_out := ColorRect.new()
	dot_out.color = Color(0, 0, 0, 0.45)
	dot_out.size = Vector2(6, 6)
	dot_out.position = Vector2(-3, -3)
	var dot := ColorRect.new()
	dot.color = Color(1, 1, 1, 0.9)
	dot.size = Vector2(4, 4)
	dot.position = Vector2(-2, -2)
	# Punkte dürfen die Maus nicht abfangen: im Ich-Modus steht der (gefangene) Mauszeiger genau hier in der Mitte
	dot_out.mouse_filter = Control.MOUSE_FILTER_IGNORE
	dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_crosshair.add_child(dot_out)
	_crosshair.add_child(dot)
	ui.add_child(_crosshair)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED and not ui_open():
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_F10:
				# Grafikmenü (Phase 10)
				if graphics_menu.visible:
					graphics_menu.close()
				else:
					open_graphics()
			KEY_ESCAPE:
				escape()
			KEY_TAB:
				toggle_company_menu()
			KEY_I:
				if not menu.is_open() and not dev_console.visible and driving == null:
					toggle_inventory()
			KEY_H:
				if not ui_open():
					hud.toggle_help()
			KEY_F8:
				if DevConsole.available() and not menu.is_open():
					if dev_console.visible:
						dev_console.close()
					else:
						dev_console.open()
					_ui_changed()
			KEY_E:
				if driving and not ui_open():
					exit_vehicle()
			KEY_V:
				# G7: im Fahrzeug Ich-Perspektive (Fahrersitz) ↔ Verfolgerkamera
				if driving and not ui_open():
					driving.toggle_view()


## ---------------------------------------------------------------- Oberfläche (G5a)
func _build_windows(layer: CanvasLayer) -> void:
	inventory_ui = InventoryWindow.new()
	inventory_ui.name = "Inventarfenster"
	inventory_ui.items_data = Vegetation._load_json("res://data/items.json")
	inventory_ui.core_call = core_call
	inventory_ui.drop_pose = func() -> Dictionary:
		var yaw := player.view_yaw
		var p := player.global_position + Basis(Vector3.UP, yaw) * Vector3(0, 0, -0.8)
		return {"x": p.x, "y": 0.0, "z": p.z, "ry": yaw}
	inventory_ui.closed.connect(_ui_changed)
	inventory_ui.map_requested.connect(func() -> void: nav.set_map_open(true))
	layer.add_child(inventory_ui)
	menu = GameMenu.new()
	menu.name = "Menue"
	menu.core_call = core_call
	menu.gfx = gfx
	if _automated:
		menu.settings_path = ""
	menu.load_settings()
	menu.apply_local = func(s: Dictionary) -> void: _apply_settings_local(s)
	menu.resumed.connect(_ui_changed)
	menu.graphics_requested.connect(open_graphics)
	menu.quit_requested.connect(quit_game)
	menu.new_game_started.connect(_respawn)
	layer.add_child(menu)
	_apply_settings_local(menu.current_settings())
	dev_console = DevConsole.new()
	dev_console.name = "DevKonsole"
	dev_console.world = self
	dev_console.closed.connect(_ui_changed)
	layer.add_child(dev_console)
	nexos = NexOS.new()
	nexos.core = func(fn: String, args: Array) -> Dictionary: return await core_call(fn, args)
	nexos.toast = func(title: String, text: String, kind: String) -> void: _on_core_event("notify", {"kind": kind, "title": title, "text": text})
	nexos.closed.connect(_ui_changed)
	layer.add_child(nexos)
	company_menu = CompanyMenu.new()
	company_menu.core = func(fn: String, args: Array) -> Dictionary: return await core_call(fn, args)
	company_menu.closed.connect(_ui_changed)
	layer.add_child(company_menu)
	tool_panel = ToolPanel.new()
	tool_panel.core = func(fn: String, args: Array) -> Dictionary: return await core_call(fn, args)
	tool_panel.closed.connect(_ui_changed)
	tool_panel.goto_requested.connect(func(sec: String) -> void:
		company_menu.open(sec)
		_ui_changed())
	layer.add_child(tool_panel)
	nexos.open_tool = func(kind: String, args: Array) -> void: open_tool(kind, args)
	avatar_editor = AvatarEditor.new()
	avatar_editor.core = func(fn: String, args: Array) -> Dictionary: return await core_call(fn, args)
	avatar_editor.toast = func(title: String, text: String, kind: String) -> void: _on_core_event("notify", {"kind": kind, "title": title, "text": text})
	avatar_editor.closed.connect(_ui_changed)
	layer.add_child(avatar_editor)
	menu.avatar_requested.connect(func() -> void:
		avatar_editor.open()
		_ui_changed())
	nav.map_toggled.connect(func(_open: bool) -> void: _ui_changed())
	CoreClient.state_replaced.connect(func() -> void:
		if CoreClient.player == null:
			_respawn())


## Ein Fenster/Menü offen? (Maus frei, Figur steht, Spieluhr hält an)
func ui_open() -> bool:
	return (avatar_editor != null and avatar_editor.visible) or (tool_panel != null and tool_panel.visible) or (nexos != null and nexos.visible) or (company_menu != null and company_menu.visible) or menu.is_open() or inventory_ui.visible or dev_console.visible or graphics_menu.visible or nav.minimap.big or visit_dialog.visible or bench_panel.visible or (break_in != null and break_in.panel.visible) or (office != null and office.panel.visible)


func _ui_changed() -> void:
	var open := ui_open()
	player.frozen = open
	# großer Stadtplan deckt das Bild ab – HUD-Karten darunter ausblenden
	hud.visible = not nav.minimap.big
	if open:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	elif not _testing:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


## Esc: oberstes Fenster schließen, sonst Pause
func escape() -> void:
	if avatar_editor and avatar_editor.visible:
		avatar_editor.close()
		return
	if tool_panel and tool_panel.visible:
		tool_panel.close()
		return
	if office and office.panel.visible:
		office.panel.close()
		return
	if company_menu and company_menu.visible:
		company_menu.close()
		return
	if nexos and nexos.visible:
		nexos.close()
		return
	if visit_dialog.visible or bench_panel.visible:
		return
	if dev_console.visible:
		dev_console.close()
	elif graphics_menu.visible:
		graphics_menu.close()
	elif inventory_ui.visible:
		inventory_ui.close()
	elif nav.minimap.big:
		nav.set_map_open(false)
	elif menu.is_open():
		menu.back()
	else:
		menu.open_pause()
	_ui_changed()


func toggle_inventory() -> void:
	if inventory_ui.visible:
		inventory_ui.close()
	else:
		if nav.minimap.big:
			nav.set_map_open(false)
		inventory_ui.open()
	_ui_changed()


func open_graphics() -> void:
	graphics_menu.open()
	_ui_changed()


func hud_toast(text: String, kind := "info", title := "") -> void:
	hud.toast(text, kind, title)


## Neues Spiel / Spielstand ohne Position: am Firmeneingang beginnen
func _respawn() -> void:
	if driving:
		exit_vehicle()
	var sp: Dictionary = builder.building.grounds.spawn
	player.set_flying(false)
	player.place(sp.x, sp.z, sp.yaw)


## Einstellungen sofort anwenden (Figur, Lautstärke)
func _apply_settings_local(s: Dictionary) -> void:
	player.apply_settings(s)
	if s.has("volume"):
		AudioServer.set_bus_volume_db(0, linear_to_db(maxf(0.0001, float(s.volume))))
	if s.has("ambience"):
		Sfx.set_ambience_enabled(bool(s.ambience))


func quit_game() -> void:
	if CoreClient.online:
		await core_call("core.save", [])
	if CoreClient._release:
		CoreClient._release = false
		await CoreClient.shutdown_session()
	get_tree().quit()


func _process(delta: float) -> void:
	if keller and keller.ok and atmosphere:
		var cam := get_viewport().get_camera_3d()
		atmosphere.set_underground(keller.inside(cam.global_position if cam else player.global_position))
	# Spieluhr des Kerns läuft, solange gespielt wird (Maus gefangen)
	if not _testing:
		CoreClient.set_clock_running(Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and not ui_open())
	_pose_acc += delta
	if _pose_acc >= 0.5 and CoreClient.online:
		_pose_acc = 0.0
		if driving:
			CoreClient.send_pose(driving.global_position, driving.heading(), driving.vehicle_id)
		else:
			CoreClient.send_pose(player.global_position, player.facing_yaw())
	_crosshair.visible = player.first_person and player.active and not player.flying and driving == null
	hand.suppressed = driving != null
	_hud_acc += delta
	if _hud_acc >= 0.2:
		_hud_acc = 0.0
		_update_hud()
	if not _testing:
		_poll_visitor(delta)
	_update_ambience(delta)


var _typing_timer := 0.0
var _keller_sig := 0
var _last_level := -1


## G10 · Raumklang (wie Game.updateAmbience): Server-Brummen nahe dem Serverraum, Wohnungsgeräusche in der Siedlung,
## Tippen der Mitarbeiter im Hauptbüro
func _update_ambience(delta: float) -> void:
	var main_menu := menu.is_open() and menu.screen == "main"
	var active := not menu.is_open() and not graphics_menu.visible
	var p := player.global_position
	var proximity := 0.0
	if not main_menu and p.y > -5.0:
		var in_server := p.x > 17.0 and p.x < 24.0 and p.z > 0.0 and p.z < 7.0
		var dist := Vector2(p.x - 20.5, p.z - 3.5).length()
		proximity = 1.0 if in_server else maxf(0.0, 0.35 * (1.0 - (dist - 3.5) / 6.0))
	Sfx.update_ambience(proximity, active)
	var nb := {"tv": 0.0, "music": 0.0}
	if not main_menu and residential and residential.ok:
		nb = residential.sound_levels(p)
	Sfx.set_neighbourhood(float(nb.tv), float(nb.music), active)
	var staff := 0
	for e in CoreClient.state.get("company", {}).get("employees", []):
		if e is Dictionary and not e.get("training"):
			staff += 1
	if staff > 0 and active and not ui_open() and driving == null and builder.room_at(p.x, p.z) == "Hauptbüro" and p.y > -5.0:
		_typing_timer -= delta
		if _typing_timer <= 0.0:
			Sfx.play("typing", 0.12 + 0.04 * staff)
			_typing_timer = 0.6 + randf() * 1.5 if randf() < 0.25 else 0.09 + randf() * 0.12


func _update_hud() -> void:
	var p := driving.global_position if driving else player.global_position
	var place := builder.room_at(p.x, p.z)
	if workshop and workshop_vehicle and workshop.contains(p):
		place = "Laderaum · %s" % workshop.vehicle_name
	elif place == "":
		var street := builder.street_near(p.x, p.z)
		place = street if street != "" else "Stadt"
	var st: Dictionary = CoreClient.state
	hud.set_company(st, CoreClient.online, CoreClient.status_text)
	if CoreClient.online:
		var c: Dictionary = CoreClient.clock
		hud.set_clock(int(c.get("minute", 0)), int(c.get("day", 1)), place, bool(c.get("running", false)))
	else:
		var tm: int = int(atmosphere.current_minute()) if atmosphere else 0
		hud.set_clock(tm, 1, place, false)
	# aktuelles Ziel: erste nicht erfüllte Mission (Reihenfolge wie im Hauptspiel)
	var done: Array = st.get("completedMissions", [])
	var mission: Dictionary = {}
	if not st.is_empty():
		for m in _missions:
			if not done.has(m.id):
				mission = m
				break
	hud.set_objective(str(mission.get("title", "")), str(mission.get("description", "")))
	var nav_text := nav.hud_line()
	if driving:
		nav_text = "%s · %s · %d km/h\n%s" % [driving.def.get("name", "Fahrzeug"), driving.plate, int(round(driving.speed_kmh())), nav_text]
	hud.set_nav(nav_text)
	# Leistungsanzeige (Grafikmenü „FPS-Anzeige“ bzw. Einstellung „Leistungsanzeige“)
	if gfx.fps_anzeige == "an":
		var fps := Engine.get_frames_per_second()
		hud.set_fps("%d FPS (%.1f ms) · %d Draw Calls · Grafik %s%s" % [fps, 1000.0 / maxf(1.0, fps), int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)), gfx.preset.capitalize(), "  [Flug]" if player.flying else ""])
	else:
		hud.set_fps("[Flug]" if player.flying else "")
	if driving:
		hud.set_help_mode("drive")
		_prompt.text = ""
	elif visit_dialog.visible or bench_panel.visible:
		hud.set_help_mode("dialog")
		_prompt.text = ""
	else:
		hud.set_help_mode("walk")
		_prompt.text = "" if ui_open() else player.prompt()


## Besucher am Empfang (Abfrage im Kern, alle 2 s)
func _poll_visitor(delta: float) -> void:
	_visitor_acc += delta
	if _visitor_acc < 2.0:
		return
	_visitor_acc = 0.0
	if not CoreClient.online:
		hud.set_visitor("")
		return
	var r: Dictionary = await CoreClient.call_core("reception/visitors.visitorStatus", [])
	hud.set_visitor(str(r.value) if r.get("ok", false) and r.value is String else "")


## ---------------------------------------------------------------- Verkehr
func _setup_traffic() -> void:
	var count: int = gfx.verkehr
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
	traffic.setup(builder.data, count, seed, builder.street.get("parkedCars", []) if not "--strassenraum=aus" in OS.get_cmdline_user_args() else [])
	print("[Verkehr] %d Fahrzeuge, %d Spuren, %d Abbiegewege, %d Ampelkreuzungen" % [traffic.cars.size(), traffic.lanes.size(), traffic.conns.size(), traffic.signals.size()])


## ---------------------------------------------------------------- Menschen (G8)
var _people_fixed := false


func _setup_people() -> void:
	var args := OS.get_cmdline_user_args()
	var n: int = gfx.passanten
	# Tests ohne Passanten (sie würden Begehbarkeit/Fahrtests stören) – außer Menschen-Test, Bildern und Messung
	var testing := Array(args).any(func(a: String) -> bool: return a.ends_with("test"))
	if testing and not "--peopletest" in args:
		n = 0
		_people_fixed = true
	for a in args:
		if a.begins_with("--passanten="):
			n = int(a.get_slice("=", 1))
			_people_fixed = true
	pedestrians = Pedestrians.new()
	pedestrians.setup(builder.data, n)
	pedestrians.player_provider = _people_player
	pedestrians.cars_provider = _people_cars
	add_child(pedestrians)
	office_people = OfficePeople.new()
	office_people.core_call = core_call
	office_people.player_provider = func() -> Vector3: return player.global_position
	add_child(office_people)
	print("[Menschen] %d Passanten (+%d auf Bänken), %d Kunden, Modell %s" % [n, pedestrians.sitters.size(), sites.size(), "geladen" if HumanBody.shared().ok else "FEHLT"])


## Spielfigur für die Passanten: Lage, draußen (Ausweichen), sichtbar (nicht im Keller)
func _people_player() -> Variant:
	var p: Vector3 = driving.global_position if driving else player.global_position
	var cam := get_viewport().get_camera_3d()
	var view: Vector3 = cam.global_position if cam and player.flying else p
	var inside := builder.room_at(p.x, p.z) != ""
	return {"pos": view, "outside": not inside and not driving, "visible": p.y > -1.5}


## Fahrzeuge für die Zebrastreifen (KI-Verkehr und Firmenwagen)
func _people_cars() -> Array:
	var out: Array = []
	if traffic:
		for c in traffic.cars:
			out.append({"pos": c.pos, "dir": c.dir})
	for v in vehicles.values():
		var cv := v as CompanyVehicle
		var f := -cv.global_transform.basis.z
		out.append({"pos": Vector2(cv.global_position.x, cv.global_position.z), "dir": Vector2(f.x, f.z).normalized()})
	return out


## Hindernisse für den Verkehr: Spielfigur (zu Fuß) und alle Firmenfahrzeuge (Kreise entlang der Längsachse)
func _traffic_obstacles() -> Array:
	var out: Array = []
	if pedestrians and pedestrians.sim:
		out.append_array(pedestrians.sim.crossing_obstacles())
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
	elif target.has_method("interact"):
		# Klingel/Haustür, Hecktür, Arbeitsbank, Schubladen … (Phase 8/9)
		target.interact()


## ---------------------------------------------------------------- Kundenbesuche (Phase 8)
func _setup_visits() -> void:
	for plot in builder.city.plots:
		var site := CustomerSite.create(plot, builder.kit)
		add_child(site)
		sites[site.customer_id] = site
		site.visit_ready.connect(_on_visit_ready)
	visit_dialog = VisitDialog.new()
	_ui.add_child(visit_dialog)
	visit_dialog.start_requested.connect(_on_visit_start)
	visit_dialog.closed.connect(_on_visit_closed)
	visit_dialog.job_action.connect(_on_job_action)
	workshop = VanWorkshop.new()
	workshop.world = self
	add_child(workshop)
	bench_panel = WorkbenchPanel.new()
	_ui.add_child(bench_panel)
	bench_panel.action.connect(_bench_action)
	bench_panel.closed.connect(_on_panel_closed)


## Montageplatz: Modell des PCs im Aufbau (Lage wie im Hauptspiel: Station auf der Reparatur-Werkbank Ostwand,
## offene Seite zum Spieler)
func _refresh_bench_pc() -> void:
	if not CoreClient.online:
		return
	if bench_pc == null:
		bench_pc = PcModel.new()
		bench_pc.name = "PC_im_Aufbau"
		bench_pc.position = Vector3(23.52, 0.909, 12.38)
		bench_pc.rotation.y = -PI
		builder.root.add_child(bench_pc)
	var r := await core_call("core.pcModel", ["main"])
	if r.get("ok", false) and r.value is Dictionary:
		bench_pc.build(r.value)


## Kernfunktion aufrufen; ohne Kern (Tests) über fake_core
func core_call(fn: String, args: Array) -> Dictionary:
	core_calls.append({"fn": fn, "args": args})
	if CoreClient.online:
		return await CoreClient.call_core(fn, args)
	if fake_core.is_valid():
		return fake_core.call(fn, args)
	return {"ok": false, "value": null, "error": "Spielkern nicht verbunden (npm run core)"}


## Kunde hat die Tür geöffnet: Gesprächsdaten vom Kern holen und den Dialog zeigen
func _on_visit_ready(site: CustomerSite) -> void:
	if visit_dialog.visible:
		return
	_visit_site = site
	site.dialog_open = true
	var r := await core_call("field/fieldservice.doorbell", [site.customer_id])
	var info: Variant = r.get("value") if r.get("ok", false) else null
	if not info is Dictionary or info.has("error"):
		var err := str(r.get("error", "")) if not info is Dictionary else str(info.error)
		_on_core_event("notify", {"kind": "warning", "title": site.company, "text": "Niemand zu sprechen: %s" % err})
		site.end_dialog()
		_visit_site = null
		return
	site.contact = str(info.get("contact", ""))
	visit_dialog.open(info)
	player.frozen = true
	if not _testing:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _on_visit_start(ticket_id: String) -> void:
	var r := await core_call("field/fieldservice.beginVisit", [ticket_id])
	var v: Variant = r.get("value")
	if not r.get("ok", false):
		visit_dialog.show_result(false, str(r.get("error", "Fehler")), ticket_id)
	elif v is Dictionary and v.has("error"):
		visit_dialog.show_result(false, str(v.error), ticket_id)
	else:
		var text := str(v.get("text", "Auftrag gestartet.")) if v is Dictionary else "Auftrag gestartet."
		await _refresh_visit()
		visit_dialog.show_result(true, text, ticket_id)


## Dialog mit frischen Daten des Kerns neu füllen (nach Start, Übergabe, Rückgabe, Bericht)
func _refresh_visit() -> void:
	if not _visit_site or not visit_dialog.visible:
		return
	var r := await core_call("field/fieldservice.doorbell", [_visit_site.customer_id])
	if r.get("ok", false) and r.value is Dictionary and not r.value.has("error"):
		visit_dialog.open(r.value)


## Gerät entgegennehmen / zurückgeben / Abschlussbericht (Phase 9)
func _on_job_action(kind: String, ticket_id: String, arg: String) -> void:
	match kind:
		"take":
			var job := _visit_job(ticket_id)
			var r := await core_call("field/fieldservice.takeOnsiteDevice", [ticket_id])
			if _core_error(r) != "":
				visit_dialog.show_result(false, _core_error(r), ticket_id)
				return
			var dev: Dictionary = job.get("device", {}) if job.get("device") is Dictionary else {}
			_spawn_device(ticket_id, str(dev.get("type", "laptop")), "%s (%s)" % [dev.get("label", "Gerät"), _visit_site.company if _visit_site else "Kunde"])
			await _refresh_visit()
			visit_dialog.show_result(true, "Du trägst das Gerät. Bring es zur Hecktür des Transporters und leg es auf die Arbeitsbank.", ticket_id)
		"return":
			var r := await core_call("field/fieldservice.returnOnsiteDevice", [ticket_id])
			if _core_error(r) != "":
				visit_dialog.show_result(false, _core_error(r), ticket_id)
				return
			_remove_device()
			await _refresh_visit()
			visit_dialog.show_result(true, "Gerät zurückgegeben. Jetzt den Abschlussbericht bestätigen lassen.", ticket_id)
		"report":
			if arg == "":
				visit_dialog.show_result(false, "Bitte die Ursache auswählen.", ticket_id)
				return
			var r := await core_call("field/fieldservice.submitReport", [ticket_id, arg, ""])
			if _core_error(r) != "":
				visit_dialog.show_result(false, _core_error(r), ticket_id)
				return
			var paid := float(r.value.get("paid", 0.0))
			await _refresh_visit()
			visit_dialog.show_result(true, "Bericht bestätigt – Rechnung gestellt: %s" % CoreClient.format_money(paid), ticket_id)


func _visit_job(ticket_id: String) -> Dictionary:
	for j in visit_dialog.info.get("jobs", []):
		if str(j.ticketId) == ticket_id:
			return j
	return {}


## Fehlertext eines Kernaufrufs (Übertragung oder Ergebnis {error} bzw. Fehlermeldung als String) – leer = Erfolg
func _core_error(r: Dictionary) -> String:
	if not r.get("ok", false):
		return str(r.get("error", "Fehler"))
	var v: Variant = r.get("value")
	if v is String:
		return v
	if v is Dictionary and v.has("error"):
		return str(v.error)
	return ""


## ---------------------------------------------------------------- Mobile Werkstatt (Phase 9)
func _spawn_device(ticket_id: String, type: String, text: String) -> void:
	# schon vorhanden (z. B. vom Zustandsabgleich erzeugt): nur Beschriftung übernehmen und in die Hand nehmen
	if device_item and is_instance_valid(device_item) and device_item.ticket_id == ticket_id:
		device_item.label = text
		if player.carried != device_item:
			if player.carried:
				player.drop()
			player.pick_up(device_item)
		return
	_remove_device()
	if player.carried:
		player.drop()
	device_item = DeviceItem.make_device(ticket_id, type, text)
	add_child(device_item)
	device_item.global_position = player.global_position + Vector3(0, 1.0, 0)
	player.pick_up(device_item)


func _remove_device() -> void:
	if device_item and is_instance_valid(device_item):
		if player.carried == device_item:
			player.carried = null
		device_item.queue_free()
	device_item = null


func enter_workshop(v: CompanyVehicle) -> void:
	if driving:
		return
	workshop_vehicle = v
	var r := await core_call("field/fieldservice.vehicleCargo", [v.vehicle_id])
	var items: Array = r.value.get("items", []) if r.get("ok", false) and r.value is Dictionary else []
	workshop.load_vehicle(v.vehicle_id, v.vtype, "%s · %s" % [v.def.get("name", "Transporter"), v.plate], items)
	var on_bench: Dictionary = bench_devices.get(v.vehicle_id, {})
	workshop.show_device(str(on_bench.get("type", "")))
	var p := workshop.entry_point()
	player.place(p.x, p.z, workshop.entry_yaw())
	Sfx.play("door", 0.7)
	_on_core_event("notify", {"kind": "info", "title": "Mobile Werkstatt", "text": "Arbeitsbank links, Regale rechts, Schubladen unter der Bank. Hinten raus: Hecktür."})


func exit_workshop() -> void:
	Sfx.play("door", 0.7)
	var v := workshop_vehicle
	workshop_vehicle = null
	bench_panel.close()
	if v == null or not is_instance_valid(v):
		var sp: Dictionary = builder.building.grounds.spawn
		player.place(sp.x, sp.z, sp.yaw)
		return
	var p: Vector3 = v.global_transform * Vector3(0, 0, -float(v.def.length) / 2.0 - 1.3)
	player.place(p.x, p.z, v.heading() + PI)


func in_workshop() -> bool:
	return workshop_vehicle != null and workshop.contains(player.global_position)


func bench_prompt() -> String:
	if player.carried is DeviceItem:
		return "%s auf die Arbeitsbank legen" % (player.carried as DeviceItem).label
	if workshop_vehicle and bench_devices.has(workshop_vehicle.vehicle_id):
		return "Gerät reparieren (Arbeitsbank)"
	return "Arbeitsbank – kein Kundengerät"


func bench_interact() -> void:
	if workshop_vehicle == null:
		return
	if player.carried is DeviceItem:
		var item := player.carried as DeviceItem
		var r := await core_call("field/fieldservice.storeDeviceInVehicle", [item.ticket_id, workshop_vehicle.vehicle_id])
		if _core_error(r) != "":
			_on_core_event("notify", {"kind": "warning", "title": "Arbeitsbank", "text": _core_error(r)})
			return
		bench_devices[workshop_vehicle.vehicle_id] = {"ticket": item.ticket_id, "type": item.device_type}
		workshop.show_device(item.device_type)
		_remove_device()
		await _open_bench("")
	elif bench_devices.has(workshop_vehicle.vehicle_id):
		await _open_bench("")
	else:
		_on_core_event("notify", {"kind": "info", "title": "Arbeitsbank", "text": "Hier liegt kein Kundengerät. Lass dir das Gerät beim Kunden geben und bring es her."})


func _open_bench(status: String, ok := true) -> void:
	var tid := str(bench_devices.get(workshop_vehicle.vehicle_id, {}).get("ticket", ""))
	var r := await core_call("field/fieldservice.benchInfo", [tid])
	if _core_error(r) != "":
		_on_core_event("notify", {"kind": "warning", "title": "Arbeitsbank", "text": _core_error(r)})
		return
	bench_panel.set_status(status, ok)
	bench_panel.open(r.value)
	player.frozen = true
	if not _testing:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _bench_action(kind: String, arg: String) -> void:
	if workshop_vehicle == null:
		return
	var vid := workshop_vehicle.vehicle_id
	var tid := str(bench_devices.get(vid, {}).get("ticket", ""))
	var r: Dictionary
	var text := ""
	match kind:
		"test":
			r = await core_call("field/fieldservice.runOnsiteTest", [tid, arg])
			text = str(r.value.get("result", "")) if _core_error(r) == "" else ""
		"diagnose":
			r = await core_call("field/fieldservice.setOnsiteDiagnosis", [tid, arg])
			text = "Diagnose festgelegt."
		"repair":
			r = await core_call("field/fieldservice.performOnsiteRepair", [tid])
			if _core_error(r) == "":
				text = str(r.value.get("text", ""))
				var cargo := await core_call("field/fieldservice.vehicleCargo", [vid])
				if cargo.get("ok", false) and cargo.value is Dictionary and cargo.value.has("items"):
					workshop.set_cargo(cargo.value.items)
				if not bool(r.value.get("ok", false)):
					await _open_bench(text, false)
					return
		"take":
			# Typ vorher merken: der Zustandsabgleich (_sync_devices) kann die Bank schon vor dem Ergebnis leeren
			var type := str(bench_devices.get(vid, {}).get("type", "laptop"))
			r = await core_call("field/fieldservice.takeDeviceFromVehicle", [tid])
			if _core_error(r) == "":
				bench_devices.erase(vid)
				workshop.show_device("")
				bench_panel.close()
				_spawn_device(tid, type, "%s (Kundengerät)" % {"laptop": "Notebook", "desktop": "Desktop-PC", "printer": "Drucker"}.get(type, "Gerät"))
				return
	var err := _core_error(r)
	await _open_bench(err if err != "" else text, err == "")


func _on_panel_closed() -> void:
	player.frozen = false
	if not _testing:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


## Gerätestand aus dem Kern übernehmen (Laden, Neuverbindung): getragenes Gerät in die Hand, Geräte auf Arbeitsbänken
func _sync_devices() -> void:
	var benches := {}
	var carried_ticket := ""
	var carried_type := ""
	for t in CoreClient.state.get("tickets", []):
		var j: Variant = t.get("onsite")
		if str(t.get("status", "")) != "in_bearbeitung" or not j is Dictionary or j.get("deviceAt") == null:
			continue
		if str(j.deviceAt) == "fahrzeug":
			benches[str(j.get("deviceVehicle", ""))] = {"ticket": str(t.id), "type": str(j.get("deviceType", "laptop"))}
		elif str(j.deviceAt) == "spieler":
			carried_ticket = str(t.id)
			carried_type = str(j.get("deviceType", "laptop"))
	bench_devices = benches
	if carried_ticket != "" and (device_item == null or not is_instance_valid(device_item)):
		_spawn_device(carried_ticket, carried_type, "%s (Kundengerät)" % {"laptop": "Notebook", "desktop": "Desktop-PC", "printer": "Drucker"}.get(carried_type, "Gerät"))


func _on_visit_closed() -> void:
	player.frozen = false
	if _visit_site:
		_visit_site.end_dialog()
	_visit_site = null
	if not _testing:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func enter_vehicle(v: CompanyVehicle) -> void:
	if driving:
		return
	driving = v
	player.set_active(false)
	v.set_driven(true)
	Sfx.play("door", 0.8)


func exit_vehicle() -> void:
	if not driving:
		return
	var v := driving
	nav.check_vehicle(v, Navigation.ARRIVE_HOLD)
	driving = null
	v.set_driven(false)
	Sfx.play("door", 0.8)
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
		if workshop and workshop.contains(Vector3(float(pos[0]), 0, float(pos[2]))):
			# im Laderaum gespeichert: am Firmeneingang weiterspielen (das Fahrzeug ist beim Laden nicht bekannt)
			var sp: Dictionary = builder.building.grounds.spawn
			player.place(sp.x, sp.z, sp.yaw)
		else:
			player.place(float(pos[0]), float(pos[2]), float(pl.get("rotation", 0.0)))
	_on_state_changed(["expansion", "fleet", "playerInv", "settings"])


## Meldung des Kerns einblenden (HUD, oben rechts); Raumwechsel → Banner
func _on_core_event(event_name: String, data: Variant) -> void:
	# G10: Geräusche des Kerns (bus „sound“) und Meldungston (wie Game.ts)
	if event_name == "sound" and data is Dictionary:
		Sfx.play(str(data.get("name", "")), float(data.get("volume", 1.0)) if data.get("volume") != null else 1.0)
		return
	if event_name == "notify" and data is Dictionary:
		var kind := str(data.get("kind", "info"))
		Sfx.play("success" if kind == "success" else "error" if kind == "error" else "notify", 0.8)
	if event_name == "info" and data is Dictionary and office:
		office.show_info(data)
		return
	if event_name == "open" and data is Dictionary:
		if office:
			office.panel.close()
		open_tool(str(data.get("kind", "")), data.get("args", []) if data.get("args") is Array else [])
		return
	if event_name == "room:changed" and data is Dictionary:
		hud.show_banner(str(data.get("name", "")))
		return
	if event_name != "notify" or not data is Dictionary:
		return
	hud.toast(str(data.get("text", "")), str(data.get("kind", "info")), str(data.get("title", "")))


func _on_state_changed(keys: Array) -> void:
	# G10: Stufenaufstieg mit Ton und Meldung (wie Game.ts – dort im Spiel, nicht im Kern)
	if keys.has("company"):
		var lvl := int(CoreClient.state.get("company", {}).get("level", 0))
		if _last_level >= 0 and lvl > _last_level and not (menu.is_open() and menu.screen == "main"):
			Sfx.play("levelup")
			_on_core_event("notify", {"kind": "success", "title": "Stufenaufstieg", "text": "Dein Unternehmen hat Stufe %d erreicht – neue Ausbauten, Aufträge und Mitarbeiterplätze sind verfügbar." % lvl})
		_last_level = lvl
	if office and (keys.has("progress") or keys.has("printer") or keys.has("devices") or keys.has("items") or keys.has("pcBuild") or keys.has("expansion")):
		office.sync_state()
	if keys.has("pcBuild") or keys.has("expansion"):
		_refresh_bench_pc()
	if keys.has("avatar") and CoreClient.state.get("avatar") is Dictionary:
		player.set_look(CoreClient.state.avatar)
	if keys.has("playerInv") and hand:
		hand.refresh(CoreClient.state.get("playerInv", {}))
	if keys.has("expansion"):
		var rooms: Array = CoreClient.state.get("expansion", {}).get("rooms", [])
		builder.set_leased(rooms)
	if nexos and nexos.visible:
		nexos.state_changed()
	if (keys.has("expansion") or keys.has("items")) and annex:
		annex.apply(CoreClient.state)
	if keys.has("fleet") and not _testing:
		sync_fleet(CoreClient.state.get("fleet", {}).get("vehicles", []))
	if (keys.has("tickets") or keys.has("fleet")) and nav and not _testing:
		nav.refresh(CoreClient.state)
	if keys.has("tickets") and workshop and CoreClient.online:
		_sync_devices()
	if (keys.has("underground") or keys.has("items")) and keller and CoreClient.online:
		# nur bei inhaltlicher Änderung (Patches enthalten immer den ganzen Zustand)
		var ks := hash(JSON.stringify([CoreClient.state.get("underground"), CoreClient.state.get("items")]))
		if ks != _keller_sig:
			_keller_sig = ks
			keller.refresh()
	if (keys.has("company") or keys.has("visitors")) and office_people and CoreClient.online:
		office_people.sync(CoreClient.state)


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
		# Transporter: begehbarer Laderaum mit Arbeitsbank (Phase 9)
		if car.vtype in ["transporter", "it-transporter"]:
			VanDoor.attach(car, self)
		# Tageszeit und Sichtweite (Phase 10)
		if atmosphere:
			car.set_night(atmosphere.night)
			car.chase.far = gfx.view_distance() + 120.0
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


## ---------------------------------------------------------------- Spielertest (G3)
## Ich-Perspektive/Third Person, Einstellungen, Bewegung wie im Hauptspiel, Zielen mit Sichtprüfung, Tragen,
## Schnellzugriff 1–5, Lampe, Ablegen/Aufheben (ohne Kern mit Ersatzantworten).
func _playertest() -> void:
	var f: Array[String] = []
	await _frames(3)
	const NORTH := PI
	# Ansicht
	_check(player.first_person and is_zero_approx(player.arm.spring_length), "Ich-Perspektive ist Standard (Kamera im Kopf)", f)
	var torso := player.model.find_children("*", "GeometryInstance3D", true, false)[0] as GeometryInstance3D
	_check(torso.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY, "eigene Figur in der Ich-Perspektive nur als Schatten", f)
	await _frames(1)
	_process(0.0)
	_check(_crosshair.visible, "Fadenkreuz sichtbar", f)
	# Mausblick: das Fadenkreuz in der Bildmitte darf die (gefangene) Maus nicht abfangen; Umsehen kommt in _input an
	_check(_crosshair.get_children().all(func(c: Node) -> bool: return (c as Control).mouse_filter == Control.MOUSE_FILTER_IGNORE), "Fadenkreuz fängt die Maus nicht ab", f)
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	var yaw0 := player.view_yaw
	var mm := InputEventMouseMotion.new()
	mm.relative = Vector2(60, 0)
	player._input(mm)
	if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		_check(not is_equal_approx(player.view_yaw, yaw0), "Mausbewegung dreht die Ansicht", f)
	else:
		print("WORLDTEST info  Mausbewegung: ohne Fenster keine gefangene Maus – nur mit Fenster prüfbar")
	player.view_yaw = yaw0
	var ev := InputEventKey.new()
	ev.keycode = KEY_V
	ev.pressed = true
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	player._unhandled_input(ev)
	_process(0.0)
	_check(not player.first_person and is_equal_approx(player.arm.spring_length, Player.TP_DISTANCE) and torso.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_ON and not _crosshair.visible, "V: Third Person (Kamera hinter der Figur, kein Fadenkreuz)", f)
	player._unhandled_input(ev)
	_check(player.first_person, "V: zurück in die Ich-Perspektive", f)
	# Einstellungen aus dem Spielstand
	player.apply_settings({"fov": 90, "mouseSensitivity": 2.0, "invertY": true, "headBob": true})
	var p0 := player.view_pitch
	player.look(Vector2(0, 10))
	_check(is_equal_approx(player.camera.fov, 90.0) and player.view_pitch > p0 and is_equal_approx(player.view_pitch - p0, 10 * Player.BASE_MOUSE * 2.0), "Einstellungen: Sichtfeld 90°, Maus ×2, Y invertiert", f)
	player.apply_settings({})
	player.view_pitch = 0.0
	# Bewegung wie im Hauptspiel: 3,0 m/s gehen, weiches Anfahren, Kopfwippen
	player.place(300.0, 50.0, NORTH)
	await _frames(10)
	var start := player.global_position
	player.view_yaw = NORTH
	player.use_override = true
	player.input_override = Vector2(0, 1)
	var bob_min := 99.0
	var bob_max := -99.0
	for i in int(1.5 * Engine.physics_ticks_per_second):
		await get_tree().physics_frame
		if i > 30:
			var rel := player.pivot.global_position.y - player.global_position.y
			bob_min = minf(bob_min, rel)
			bob_max = maxf(bob_max, rel)
	var v := Vector2(player.velocity.x, player.velocity.z).length()
	player.input_override = Vector2.ZERO
	_check(absf(v - Player.WALK) < 0.1 and player.global_position.distance_to(start) > 3.5, "Gehen %.2f m/s (Hauptspiel 3,0)" % v, f)
	_check(bob_max - bob_min > 0.02, "Kopfwippen beim Gehen (%.3f m)" % (bob_max - bob_min), f)
	player.use_override = false
	# Zielen in der Ich-Perspektive: Ziel vor der Figur, nicht daneben, nicht hinter einer Wand
	var ip := InteractPoint.new()
	ip.prompt_cb = func() -> String: return "Testpunkt"
	ip.add_to_group("interactable")
	add_child(ip)
	player.place(300.0, 50.0, NORTH)
	ip.global_position = player.global_position + Vector3(0, 1.0, 1.3)  # NORTH: vorwärts = +z
	await _frames(3)
	_check(player.target == ip, "Ziel in Blickrichtung anvisiert", f)
	player.view_yaw = NORTH + PI / 2.0
	await _frames(2)
	_check(player.target != ip, "Ziel außerhalb des Fadenkreuzes nicht anvisiert", f)
	player.view_yaw = NORTH
	var wall := StaticBody3D.new()
	var ws := CollisionShape3D.new()
	var wb := BoxShape3D.new()
	wb.size = Vector3(3, 3, 0.2)
	ws.shape = wb
	wall.add_child(ws)
	add_child(wall)
	wall.global_position = player.global_position + Vector3(0, 1.2, 0.7)
	await _frames(3)
	_check(player.target != ip, "Ziel hinter einer Wand nicht anvisiert", f)
	wall.queue_free()
	ip.queue_free()
	await _frames(2)
	# Tragen in der Ich-Perspektive: Karton vor der Kamera
	var box: Carriable = builder.carriables[0]
	var t := await _press_e_at(box.global_position.x, box.global_position.z + 1.2, NORTH + PI)
	await _frames(3)
	var cam_local := player.camera.global_transform.affine_inverse() * box.global_position
	_check(player.carried == box and cam_local.z < -0.3 and cam_local.z > -1.2 and absf(cam_local.x) < 0.3, "Karton vor der Kamera getragen (%.2f m)" % -cam_local.z, f)
	player.drop()
	await _frames(2)
	# Schnellzugriff, Lampe, Ablegen/Aufheben – ohne Kern mit Ersatzantworten (an freier Stelle)
	player.place(300.0, 60.0, NORTH)
	await _frames(2)
	var calls := []
	fake_core = func(fn: String, args: Array) -> Dictionary:
		calls.append([fn, args])
		return {"ok": true, "value": null}
	var inv := {
		"items": [
			{"uid": "i1", "def": "taschenlampe", "qty": 1, "slot": 0},
			{"uid": "i2", "def": "energydrink", "qty": 3, "slot": 1},
		],
		"hotbar": ["i1", "i2", null, null, null], "selected": 0, "bag": null, "worn": [], "lightOn": null,
		"dropped": [], "boostUntil": 0,
	}
	hand.refresh(inv)
	var txt := (hand._slots[0].get_node("Text") as Label).text
	_check(txt.contains("Taschenlampe") and (hand._slots[1].get_node("Text") as Label).text.contains("×3"), "Schnellzugriff zeigt Gegenstände (%s)" % txt.replace("\n", " "), f)
	var k2 := InputEventKey.new()
	k2.keycode = KEY_2
	k2.pressed = true
	hand._unhandled_input(k2)
	await _frames(1)
	_check(calls.size() > 0 and calls[-1][0] == "inventory/inventory.selectHotbar" and calls[-1][1] == [1], "Taste 2 wählt Platz 2 (Kern)", f)
	await hand.use_selected()
	_check(calls[-1][0] == "inventory/inventory.useItem" and calls[-1][1] == ["i1"], "R benutzt den gewählten Gegenstand", f)
	inv.lightOn = "i1"
	hand.refresh(inv)
	hand._process(0.0)
	_check(hand.light_on(), "Lampe leuchtet in Blickrichtung", f)
	hand.suppressed = true
	hand._process(0.0)
	_check(not hand.light_on(), "Lampe aus während der Fahrt", f)
	hand.suppressed = false
	await hand.drop_selected()
	var drop_args: Array = calls[-1][1]
	_check(calls[-1][0] == "inventory/inventory.dropItem" and drop_args[0] == "i1" and Vector2(drop_args[2].x - player.global_position.x, drop_args[2].z - player.global_position.z).length() < 1.2, "Q legt den Gegenstand vor der Figur ab", f)
	var here := player.global_position + Basis(Vector3.UP, player.view_yaw) * Vector3(0, 0, -1.0)
	inv.dropped = [{"entry": {"uid": "d1", "def": "ring", "qty": 1, "slot": 0}, "x": here.x, "y": 0.0, "z": here.z, "ry": 0.0, "day": 1}]
	hand.refresh(inv)
	await _frames(3)
	_check(hand.dropped_count() == 1 and player.target != null and player.prompt().contains("Goldring aufheben"), "abgelegter Gegenstand liegt in der Welt („%s“)" % player.prompt(), f)
	player.interact()
	await _frames(2)
	_check(calls[-1][0] == "inventory/inventory.pickUpDropped" and calls[-1][1] == ["d1"], "E hebt ihn wieder auf (Kern)", f)
	inv.dropped = []
	hand.refresh(inv)
	await _frames(1)
	_check(hand.dropped_count() == 0, "aufgehobener Gegenstand verschwindet", f)
	# Laufgeschwindigkeit nach Last (über 75 % der Tragfähigkeit 6 kg → 90 %)
	inv.items.append({"uid": "i3", "def": "pc-tower", "qty": 1, "slot": 2})
	hand.refresh(inv)
	_check(is_equal_approx(player.speed_factor, 0.9), "schwer beladen: Laufgeschwindigkeit 90 %", f)
	fake_core = Callable()
	print("PLAYERTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Inventar gegen den echten Spielkern (G3, npm run godot:coretest): Taschenlampe auf Platz 1 (vom Testskript
## vorbereitet) wählen, einschalten, ablegen, wieder aufheben – Zustand jeweils aus dem Kern.
func _inventorytest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	_check(CoreClient.online, "mit dem Spielkern verbunden", f)
	player.place(300.0, 60.0, PI)
	await _frames(3)
	var inv_of := func() -> Dictionary: return CoreClient.state.get("playerInv", {})
	# Taschenlampe (vom Testskript ins Inventar gelegt) auf Platz 1 legen – wie im Inventarfenster
	var lamp_uid := ""
	for e in inv_of.call().get("items", []):
		if str(e.def) == "taschenlampe":
			lamp_uid = str(e.uid)
	await core_call("inventory/inventory.assignHotbar", [0, lamp_uid])
	await _wait_until(func() -> bool: return str(inv_of.call().get("hotbar", [null])[0]) == lamp_uid, 3.0)
	await _frames(2)
	var items_before := (inv_of.call().get("items", []) as Array).size()
	_check(lamp_uid != "" and (hand._slots[0].get_node("Text") as Label).text.contains("Taschenlampe"), "Taschenlampe auf Platz 1 (Kern → Schnellzugriff)", f)
	if int(inv_of.call().get("selected", -1)) != 0:
		await hand.select(0)
	await _wait_until(func() -> bool: return int(inv_of.call().get("selected", -1)) == 0, 3.0)
	_check(int(inv_of.call().get("selected", -1)) == 0, "Platz 1 gewählt (Kern)", f)
	await hand.use_selected()
	await _wait_until(func() -> bool: return str(inv_of.call().get("lightOn", "")) == lamp_uid, 3.0)
	await _frames(2)
	_check(hand.light_on(), "R: Lampe eingeschaltet (Kern), Lichtkegel an", f)
	await hand.use_selected()
	await _wait_until(func() -> bool: return inv_of.call().get("lightOn") == null, 3.0)
	await _frames(2)
	_check(not hand.light_on(), "R: Lampe wieder aus", f)
	await hand.drop_selected()
	await _wait_until(func() -> bool: return hand.dropped_count() == 1, 3.0)
	_check(hand.dropped_count() == 1 and (inv_of.call().get("items", []) as Array).size() == items_before - 1, "Q: abgelegt, liegt in der Welt", f)
	await _frames(3)
	_check(player.prompt().contains("Taschenlampe aufheben"), "Ziel „%s“" % player.prompt(), f)
	player.interact()
	await _wait_until(func() -> bool: return hand.dropped_count() == 0, 3.0)
	_check(hand.dropped_count() == 0 and (inv_of.call().get("items", []) as Array).size() == items_before, "E: wieder aufgehoben (Kern)", f)
	print("INVENTORYTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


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
	# freie Stelle der Westwand (Einrichtung des Hauptspiels seit G4: Möbel bei z 2,4–4,4)
	player.place(1.2, 5.4, WEST)
	p = await _walk(WEST, 1.5)
	_check(p.x > 0.2 and p.x < 0.8, "Außenwand West blockiert (x=%.2f)" % p.x, f)
	# G4: Einrichtung des Stammgebäudes aus dem Hauptspiel – geladen, zusammengefasst, Licht und Kollision
	var ci := builder.company_interior
	if CompanyInterior.available() and not "--interior=godot" in OS.get_cmdline_user_args():
		_check(ci != null and ci.stats.parts > 1000 and ci.stats.meshes < 250 and ci.stats.lights > 5 and ci.stats.colliders > 20, "Einrichtung aus dem Hauptspiel: %d Teile → %d Meshes, %d Lichter, %d Kollisionsflächen" % [ci.stats.parts, ci.stats.meshes, ci.stats.lights, ci.stats.colliders] if ci else "Einrichtung aus dem Hauptspiel fehlt", f)
		# Möbel blockieren wie im Hauptspiel (Kollisionsfläche x 1,475–2,025 / z 2,9–3,9 im Empfang)
		player.place(2.9, 3.4, WEST)
		p = await _walk(WEST, 1.2)
		_check(p.x > 2.2 and p.x < 2.6, "Möbel im Empfang blockiert (x=%.2f)" % p.x, f)
		var lit := builder.root.find_children("*", "OmniLight3D", true, false).filter(func(l: OmniLight3D) -> bool: return l.position.x < 24.0 and l.position.x > 0.0 and l.position.z > 0.0 and l.position.z < 16.5)
		_check(lit.size() == ci.stats.lights, "Stammräume nur mit den Lichtern des Hauptspiels (%d, keine doppelten)" % lit.size(), f)
	else:
		_check(ci == null and builder.stats.furniture >= 80, "vereinfachte Einrichtung (Rückfall): %d Möbel" % builder.stats.furniture, f)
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
	var core_fleet := not fleet.is_empty()  # Testfahrzeuge kennt der Kern nicht (keine Parkposition)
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
		if CoreClient.online and core_fleet:
			await get_tree().create_timer(0.6).timeout
			var saved: Dictionary = {}
			for v in CoreClient.state.get("fleet", {}).get("vehicles", []):
				if str(v.id) == car.vehicle_id:
					saved = v
			_check(not saved.is_empty() and Vector2(float(saved.x) - car.global_position.x, float(saved.z) - car.global_position.z).length() < 0.5, "Parkposition im Kern gespeichert (%s)" % str(saved.get("x", "?")), f)
	player.use_override = false
	print("WORLDTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- GPS-Prüfung
## Route und Neuberechnung prüfen, dann fährt ein Autopilot mit echter Fahrphysik zum Kunden und zurück zur Firma.
## Ohne Kern mit Testzustand; mit Kern (--core-port/--core-token) mit dessen Fuhrpark und Aufträgen.
func _gpstest() -> void:
	var f: Array[String] = []
	await _frames(3)
	# Mit Kern (--core-port=…): auf die Verbindung warten, dann dessen Fuhrpark und Aufträge verwenden
	if Array(OS.get_cmdline_user_args()).any(func(x: String) -> bool: return x.begins_with("--core-port")):
		var waited := 0.0
		while not CoreClient.online and waited < 8.0:
			await get_tree().create_timer(0.2).timeout
			waited += 0.2
		_check(CoreClient.online, "mit dem Spielkern verbunden", f)
	var customer := "baeckerei-schmitz"
	if not CoreClient.online:
		CoreClient.state["fleet"] = {"vehicles": [{"id": "veh-g1", "type": "transporter", "plate": "K-NX 107", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0}]}
		CoreClient.state["tickets"] = [{"id": "t-1", "kind": "onsite", "status": "in_bearbeitung", "customerId": customer}]
	else:
		for t in CoreClient.state.get("tickets", []):
			if str(t.get("kind", "")) == "onsite" and str(t.get("status", "")) == "in_bearbeitung":
				customer = str(t.customerId)
	sync_fleet(CoreClient.state.get("fleet", {}).get("vehicles", []))
	nav.refresh(CoreClient.state)
	await _frames(30)
	_check(nav.has_dest(customer), "Ziel aus dem Auftrag: %s" % customer, f)
	# Routen: Länge wie im Straßennetz der Weltdaten (TypeScript), für alle Kunden
	var worst := 0.0
	for plot in builder.city.plots:
		var r := nav.gps.route(builder.city.companyAccess, plot.access)
		worst = maxf(worst, absf(float(r.length) - float(plot.routeMeters)))
	_check(worst < 0.2, "Routenlängen wie im Straßennetz (Abweichung %.2f m)" % worst, f)
	var car: CompanyVehicle = vehicles.values()[0]
	var door_pt := car.interact_point()
	enter_vehicle(car)
	nav.set_target(customer, true)
	await _frames(2)
	var plot_route := nav.route_len
	_check(nav.route.size() >= 3 and plot_route > 100.0, "Route zum Kunden: %d Punkte, %.0f m" % [nav.route.size(), plot_route], f)
	_check(nav.minimap.route.size() == nav.route.size(), "Minikarte zeigt die Route", f)
	# Neuberechnung: Fahrzeug 40 m von der Route wegsetzen
	var old_start: Vector2 = nav.route[0]
	car.place(40.0, 60.0, -PI / 2.0)
	await _frames(3)
	_check((nav.route[0] as Vector2).distance_to(Vector2(40, 60)) < 1.0 and old_start.distance_to(nav.route[0]) > 30.0, "Neuberechnung nach Abweichung", f)
	car.place(12.6, -1.9, -PI / 2.0)
	await _frames(20)
	nav.vehicle_at[car.vehicle_id] = "office"
	nav.calls.clear()
	nav.recompute()
	# Autopilot: Firma → Kunde
	car.use_override = true
	var ok := await _autodrive(car, 90.0)
	var arrived := nav.calls.filter(func(c: Dictionary) -> bool: return c.fn.ends_with("arriveVehicle"))
	var departed := nav.calls.filter(func(c: Dictionary) -> bool: return c.fn.ends_with("departVehicle"))
	_check(not departed.is_empty(), "Abfahrt gemeldet (Firmengelände verlassen)", f)
	_check(ok and not arrived.is_empty() and str(arrived[0].args[1]) == customer, "Ankunft beim Kunden gemeldet (%s)" % (str(arrived[0].args) if not arrived.is_empty() else "keine"), f)
	if not arrived.is_empty():
		var m := float(arrived[0].args[2])
		_check(m > plot_route * 0.8 and m < plot_route * 1.5, "gefahrene Strecke %.0f m (Route %.0f m)" % [m, plot_route], f)
	_check(nav.target_id == "office", "nächstes Ziel automatisch: Firma (%s)" % nav.target_id, f)
	if CoreClient.online:
		await get_tree().create_timer(0.6).timeout
		var at := ""
		for v in CoreClient.state.get("fleet", {}).get("vehicles", []):
			if str(v.id) == car.vehicle_id:
				at = str(v.at)
		_check(at == customer and str(CoreClient.state.get("field", {}).get("at", "")) == customer, "Kern: Fahrzeug und Spieler beim Kunden (%s)" % at, f)
		var arrived_at: Variant = null
		for t in CoreClient.state.get("tickets", []):
			if str(t.get("customerId", "")) == customer and t.get("onsite") is Dictionary:
				arrived_at = t.onsite.get("arrivedAt")
		_check(arrived_at != null, "Kern: Arbeitszeit beim Kunden gestartet", f)
	# Rückfahrt zur Firma
	nav.calls.clear()
	ok = await _autodrive(car, 90.0)
	arrived = nav.calls.filter(func(c: Dictionary) -> bool: return c.fn.ends_with("arriveVehicle"))
	_check(ok and not arrived.is_empty() and str(arrived[0].args[1]) == "office", "Rückfahrt: Ankunft auf dem Firmengelände", f)
	car.use_override = false
	exit_vehicle()
	door_pt = door_pt
	print("GPSTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Besuchsprüfung (Phase 8)
## Ablauf wie im Spiel: Fahrzeug beim Kunden parken, aussteigen, zur Haustür gehen, klingeln, Kunde öffnet,
## Dialog, Auftrag starten; danach weggehen (Tür schließt) und ein Kunde ohne Auftrag.
## Ohne Kern mit Ersatzantworten (fake_core); mit Kern (--core-port/--core-token) mit dessen Aufträgen.
func _wait_until(cond: Callable, seconds: float) -> bool:
	var t := 0.0
	while t < seconds:
		if cond.call():
			return true
		await get_tree().physics_frame
		t += 1.0 / Engine.physics_ticks_per_second
	return cond.call()


func _walk_to(target: Vector3, stop: float, seconds: float) -> float:
	player.use_override = true
	var t := 0.0
	while t < seconds:
		var d := Vector2(target.x - player.global_position.x, target.z - player.global_position.z)
		if d.length() < stop:
			break
		player.view_yaw = atan2(-d.x, -d.y)
		player.input_override = Vector2(0, 1)
		await get_tree().physics_frame
		t += 1.0 / Engine.physics_ticks_per_second
	player.input_override = Vector2.ZERO
	await _frames(2)
	return Vector2(target.x - player.global_position.x, target.z - player.global_position.z).length()


func _fake_visit_core(fn: String, args: Array) -> Dictionary:
	var cust := str(args[0]) if not args.is_empty() else ""
	if fn.ends_with("doorbell"):
		var jobs: Array = []
		if cust == "baeckerei-schmitz":
			jobs.append({"ticketId": "t-1", "number": "T-1001", "title": "Hardwareaustausch bei Bäckerei Schmitz", "problem": "Der PC am Empfang startet nicht mehr.", "station": "Arbeitsplatz-PC", "work": "device", "minutes": 45, "started": false, "solved": false, "missingTools": [], "missingParts": []})
		return {"ok": true, "value": {"customerId": cust, "company": sites[cust].company if sites.has(cust) else cust, "contact": "Maria Schmitz" if jobs.size() else "Test Kunde", "role": "Inhaberin", "greeting": "Schön, dass Sie da sind!" if jobs.size() else "Wir haben heute eigentlich keinen Termin mit Ihnen.", "arrived": true, "vehicle": "Transporter", "jobs": jobs}}
	if fn.ends_with("beginVisit"):
		return {"ok": true, "value": {"open": "device", "text": "Auftrag T-1001 läuft: Arbeitsplatz-PC – die Arbeit erledigst du in der Gerätediagnose."}}
	return {"ok": false, "value": null, "error": "unbekannt"}


func _visittest() -> void:
	var f: Array[String] = []
	await _frames(3)
	var with_core := Array(OS.get_cmdline_user_args()).any(func(x: String) -> bool: return x.begins_with("--core-port"))
	if with_core:
		await _wait_until(func() -> bool: return CoreClient.online, 8.0)
		_check(CoreClient.online, "mit dem Spielkern verbunden", f)
	var customer := "baeckerei-schmitz"
	var ticket_id := "t-1"
	if not CoreClient.online:
		CoreClient.state["fleet"] = {"vehicles": [{"id": "veh-v1", "type": "transporter", "plate": "K-NX 107", "at": customer, "x": 0, "z": 0, "heading": 0}]}
		fake_core = _fake_visit_core
	else:
		for t in CoreClient.state.get("tickets", []):
			if str(t.get("kind", "")) == "onsite" and str(t.get("status", "")) == "in_bearbeitung":
				customer = str(t.customerId)
				ticket_id = str(t.id)
	sync_fleet(CoreClient.state.get("fleet", {}).get("vehicles", []))
	nav.refresh(CoreClient.state)
	await _frames(5)
	var car: CompanyVehicle = vehicles.values()[0]
	var site: CustomerSite = sites[customer]
	var plot: Dictionary = {}
	for p in builder.city.plots:
		if str(p.customerId) == customer:
			plot = p
	# 1.–2. Mit dem Fahrzeug auf dem Stellplatz des Kunden anhalten (die Fahrt dorthin prüft --gpstest),
	# die Navigation meldet Abfahrt/Ankunft wie im Spiel; dann aussteigen
	var spot: Dictionary = plot.parking[0]
	enter_vehicle(car)
	await _frames(5)
	car.place(float(spot.x), float(spot.z), atan2(-float(spot.dirX), -float(spot.dirZ)))
	await get_tree().create_timer(2.0).timeout
	exit_vehicle()
	await _frames(5)
	if CoreClient.online:
		await _wait_until(func() -> bool: return str(CoreClient.state.get("field", {}).get("at", "")) == customer, 3.0)
		_check(str(CoreClient.state.get("field", {}).get("at", "")) == customer, "Kern: Ankunft beim Kunden (%s)" % str(CoreClient.state.get("field", {}).get("at", "")), f)
	_check(player.active and player.global_position.distance_to(car.global_position) < 4.0, "geparkt und ausgestiegen (%.1f m vom Fahrzeug)" % player.global_position.distance_to(car.global_position), f)
	# 3. zum Hauseingang gehen (hinter dem Fahrzeug herum, dann vor die Klingel)
	var here := site.to_local(player.global_position)
	await _walk_to(site.to_global(Vector3(here.x, 0, 9.5)), 0.5, 8.0)
	await _walk_to(site.to_global(Vector3(0.5, 0, 9.5)), 0.5, 8.0)
	var front := site.to_global(Vector3(0.5, 0, 1.1))
	var left := await _walk_to(front, 0.4, 12.0)
	player.use_override = false
	# zur Tür schauen (Vorwärts der Figur = −lokales Z der Tür)
	player.view_yaw = site.rotation.y
	player.model.rotation.y = site.rotation.y
	await _frames(3)
	_check(left < 0.8, "zum Hauseingang gegangen (Rest %.1f m)" % left, f)
	_check(player.target == site and player.prompt().contains("Klingeln"), "Klingel anvisiert („%s“)" % player.prompt(), f)
	# 4. klingeln
	player.interact()
	await _frames(2)
	_check(site.state == CustomerSite.State.RINGING and site._chime.visible, "Klingeln (Ding-Dong)", f)
	# 5. Kunde öffnet die Tür
	var opened := await _wait_until(func() -> bool: return site.is_open(), 6.0)
	_check(opened and site.figure.visible and site.figure.position.z > 0.3, "Kunde öffnet die Tür und tritt heraus", f)
	# 6. Kundendialog
	var shown := await _wait_until(func() -> bool: return visit_dialog.visible, 4.0)
	var jobs: Array = visit_dialog.info.get("jobs", [])
	_check(shown and str(visit_dialog.info.get("contact", "")) != "" and jobs.size() >= 1, "Kundendialog: %s, %d Anliegen" % [visit_dialog.info.get("contact", "?"), jobs.size()], f)
	_check(player.frozen, "Figur steht still während des Gesprächs", f)
	if not jobs.is_empty():
		ticket_id = str(jobs[0].ticketId)
		_check(str(jobs[0].problem) != "" and str(jobs[0].station) != "", "Anliegen und Station genannt („%s“ – %s)" % [str(jobs[0].problem).left(40), jobs[0].station], f)
	# 7. Auftrag starten
	visit_dialog.start(ticket_id)
	var started := await _wait_until(func() -> bool: return visit_dialog._status != null and visit_dialog._status.visible, 4.0)
	var status_text := visit_dialog._status.text if visit_dialog._status != null else ""
	_check(started and status_text.contains("läuft"), "Auftrag gestartet („%s“)" % status_text.left(60), f)
	if CoreClient.online:
		await get_tree().create_timer(0.5).timeout
		var started_at: Variant = null
		var log_ok := false
		for t in CoreClient.state.get("tickets", []):
			if str(t.id) == ticket_id and t.get("onsite") is Dictionary:
				started_at = t.onsite.get("startedAt")
				log_ok = Array(t.onsite.get("log", [])).any(func(l: String) -> bool: return l.begins_with("Geklingelt"))
		_check(started_at != null and log_ok, "Kern: Auftrag gestartet und im Arbeitsprotokoll", f)
		var again := await core_call("field/fieldservice.beginVisit", [ticket_id])
		_check(again.ok and again.value is Dictionary and not again.value.has("error"), "erneuter Start ist harmlos", f)
	# verabschieden und gehen: Tür schließt
	visit_dialog.close()
	await _frames(2)
	_check(not player.frozen and not visit_dialog.visible, "verabschiedet, Figur wieder steuerbar", f)
	var away := site.to_global(Vector3(0, 0, 13.0))
	player.place(away.x, away.z, 0.0)
	var closed := await _wait_until(func() -> bool: return site.state == CustomerSite.State.IDLE, 6.0)
	_check(closed and not site.figure.visible and site.amount < 0.05, "Tür geschlossen, nachdem man gegangen ist", f)
	# Kunde ohne Auftrag
	var other: CustomerSite = null
	for id in sites:
		if id != customer:
			other = sites[id]
			break
	var front2 := other.to_global(Vector3(0.5, 0, 1.1))
	player.place(front2.x, front2.z, other.rotation.y)
	player.view_yaw = other.rotation.y
	await _frames(3)
	other.interact()
	await _wait_until(func() -> bool: return visit_dialog.visible, 8.0)
	_check(visit_dialog.visible and Array(visit_dialog.info.get("jobs", [])).is_empty() and visit_dialog._buttons.is_empty(), "Kunde ohne Auftrag: Gespräch ohne Auftragsstart („%s“)" % str(visit_dialog.info.get("greeting", "")).left(50), f)
	visit_dialog.close()
	# unterschiedliche Gebäude/Türen und Kunden
	var styles := {}
	var looks := {}
	for s in sites.values():
		styles[(s as CustomerSite).template] = true
		looks[(s as CustomerSite).look_key] = true
	_check(sites.size() == builder.city.plots.size() and styles.size() >= 3 and looks.size() >= 4, "%d Kunden, %d Gebäude-/Türtypen, %d verschiedene Kundenfiguren" % [sites.size(), styles.size(), looks.size()], f)
	print("VISITTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Werkstattprüfung (Phase 9)
## Ohne Kern: kleine Ersatzsimulation des Geräteauftrags (Zustand in _ws_fake)
var _ws_fake := {"at": "kunde", "solved": false, "diagnosis": null, "tests": [], "ram": 2}


func _fake_workshop_core(fn: String, args: Array) -> Dictionary:
	var F := _ws_fake
	var ok := func(v: Variant) -> Dictionary: return {"ok": true, "value": v}
	match fn.get_slice(".", 1):
		"doorbell":
			var job := {"ticketId": "t-1", "number": "T-1001", "title": "Notebook startet nicht", "problem": "Das Notebook piept nur noch.", "station": "Arbeitsplatz-PC", "work": "device", "minutes": 45, "started": true, "solved": F.solved, "missingTools": [], "missingParts": [], "device": {"type": "laptop", "label": "Notebook", "at": F.at}, "causes": [{"id": "ram", "label": "Arbeitsspeicher defekt"}, {"id": "ssd", "label": "SSD defekt"}] if F.solved else []}
			return ok.call({"customerId": str(args[0]), "company": sites[str(args[0])].company, "contact": "Maria Schmitz", "role": "Inhaberin", "greeting": "Hallo!", "arrived": true, "vehicle": "Transporter", "jobs": [job] if str(args[0]) == "baeckerei-schmitz" else []})
		"takeOnsiteDevice":
			F.at = "spieler"
			return ok.call(null)
		"vehicleCargo":
			return ok.call({"name": "Transporter (K-NX 107)", "capacity": 30, "used": 4, "items": [{"id": "tool-kit", "name": "Werkzeugkoffer", "kind": "tool", "count": 1, "tool": true}, {"id": "lap-ram8", "name": "Notebook-RAM 8 GB", "kind": "ram", "count": F.ram, "tool": false}, {"id": "ssd-500", "name": "NVMe-SSD 500 GB", "kind": "ssd", "count": 1, "tool": false}]})
		"storeDeviceInVehicle":
			F.at = "fahrzeug"
			return ok.call(null)
		"takeDeviceFromVehicle":
			F.at = "spieler"
			return ok.call(null)
		"benchInfo":
			return ok.call({"ticketId": "t-1", "number": "T-1001", "device": "Notebook", "problem": "Das Notebook piept nur noch.", "onBench": F.at == "fahrzeug", "vehicle": "Transporter", "tests": [{"id": "post", "label": "Einschalten und Signaltöne", "minutes": 5, "done": F.tests.has("post"), "result": "3 × Piepen" if F.tests.has("post") else null}, {"id": "ramtest", "label": "Speichertest", "minutes": 10, "done": F.tests.has("ramtest"), "result": "Fehler in Modul 1" if F.tests.has("ramtest") else null}], "faults": [{"id": "ram", "label": "Arbeitsspeicher defekt", "part": "Notebook-RAM 8 GB", "partId": "lap-ram8", "inVehicle": F.ram, "minutes": 20}, {"id": "ssd", "label": "SSD defekt", "part": "NVMe-SSD 500 GB", "partId": "ssd-500", "inVehicle": 1, "minutes": 75}], "diagnosis": F.diagnosis, "solved": F.solved, "failedAttempts": 0, "log": []})
		"runOnsiteTest":
			F.tests.append(str(args[1]))
			return ok.call({"result": "3 × Piepen"})
		"setOnsiteDiagnosis":
			F.diagnosis = str(args[1])
			return ok.call(null)
		"performOnsiteRepair":
			if F.diagnosis == "ram":
				F.solved = true
				F.ram = int(F.ram) - 1
				return ok.call({"ok": true, "text": "Funktionstest bestanden."})
			return ok.call({"ok": false, "text": "Fehler besteht weiter."})
		"returnOnsiteDevice":
			F.at = "zurueck"
			return ok.call(null)
		"submitReport":
			return ok.call({"paid": 145.0})
	return {"ok": false, "value": null, "error": "unbekannt: %s" % fn}


func _workshoptest() -> void:
	var f: Array[String] = []
	await _frames(3)
	var with_core := Array(OS.get_cmdline_user_args()).any(func(x: String) -> bool: return x.begins_with("--core-port"))
	if with_core:
		await _wait_until(func() -> bool: return CoreClient.online, 8.0)
		_check(CoreClient.online, "mit dem Spielkern verbunden", f)
	var customer := "baeckerei-schmitz"
	var ticket_id := "t-1"
	var fault := "ram"
	if not CoreClient.online:
		CoreClient.state["fleet"] = {"vehicles": [{"id": "veh-w1", "type": "transporter", "plate": "K-NX 107", "at": customer, "x": 0, "z": 0, "heading": 0}]}
		fake_core = _fake_workshop_core
	else:
		for t in CoreClient.state.get("tickets", []):
			if str(t.get("kind", "")) == "onsite" and str(t.get("status", "")) == "in_bearbeitung":
				customer = str(t.customerId)
				ticket_id = str(t.id)
				fault = str(t.onsite.fault)
	sync_fleet(CoreClient.state.get("fleet", {}).get("vehicles", []))
	nav.refresh(CoreClient.state)
	await _frames(5)
	var car: CompanyVehicle = vehicles.values()[0]
	var site: CustomerSite = sites[customer]
	var plot: Dictionary = {}
	for p in builder.city.plots:
		if str(p.customerId) == customer:
			plot = p
	var spot: Dictionary = plot.parking[0]
	enter_vehicle(car)
	await _frames(5)
	car.place(float(spot.x), float(spot.z), atan2(-float(spot.dirX), -float(spot.dirZ)))
	await get_tree().create_timer(2.0).timeout
	exit_vehicle()
	await _frames(5)
	_check(car.get_node_or_null("Hecktuer") is VanDoor, "Transporter hat eine Hecktür zum Laderaum", f)
	# Klingeln, Auftrag besprechen (mit Kern: starten), Gerät entgegennehmen
	var front := site.to_global(Vector3(0.5, 0, 1.1))
	player.place(front.x, front.z, site.rotation.y)
	await _frames(3)
	site.interact()
	await _wait_until(func() -> bool: return visit_dialog.visible, 8.0)
	if CoreClient.online:
		visit_dialog.start(ticket_id)
		await _wait_until(func() -> bool: return visit_dialog._status != null and visit_dialog._status.visible, 4.0)
	var job := _visit_job(ticket_id)
	_check(job.get("device") is Dictionary, "Geräteauftrag im Dialog (%s)" % str(job.get("device", {}).get("label", "?")) if job.get("device") is Dictionary else "Geräteauftrag im Dialog", f)
	await _on_job_action("take", ticket_id, "")
	_check(player.carried is DeviceItem and (player.carried as DeviceItem).ticket_id == ticket_id, "Gerät vom Kunden entgegengenommen und getragen", f)
	visit_dialog.close()
	await _frames(2)
	# zur Hecktür, Laderaum betreten
	var rear: Vector3 = car.global_transform * Vector3(0, 0, -float(car.def.length) / 2.0 - 1.1)
	player.place(rear.x, rear.z, car.heading() )
	player.view_yaw = car.heading()
	player.model.rotation.y = car.heading()
	await _frames(4)
	_check(player.target is VanDoor, "Hecktür anvisiert („%s“)" % player.prompt(), f)
	player.interact()
	await _wait_until(func() -> bool: return workshop.contains(player.global_position), 3.0)
	await _frames(5)
	_check(in_workshop(), "im Laderaum (%s)" % workshop.vehicle_name, f)
	_check(player.carried is DeviceItem, "Gerät beim Betreten weiter in der Hand", f)
	_check(workshop.bins_root.get_child_count() >= 2 and workshop.tools_root.get_child_count() >= 1, "Regale mit Ladung (%d Fächer), Werkzeug an der Wand" % workshop.bins_root.get_child_count(), f)
	# Schublade öffnen und schließen
	var d0 := workshop.get_node("SchubladeGriff1") as InteractPoint
	d0.interact()
	await get_tree().create_timer(0.6).timeout
	var moved := workshop.drawers[0].position.z - (-VanWorkshop.W / 2.0 + 0.32 + 0.29)
	_check(workshop.is_drawer_open(0) and moved > 0.3, "Schublade geöffnet (%.2f m herausgezogen)" % moved, f)
	d0.interact()
	await get_tree().create_timer(0.6).timeout
	_check(not workshop.is_drawer_open(0), "Schublade geschlossen", f)
	# zur Arbeitsbank gehen, Gerät ablegen
	var bench_front := workshop.to_global(Vector3(1.45, 0, 0.2))
	var rest := await _walk_to(bench_front, 0.25, 6.0)
	player.use_override = false
	player.view_yaw = 0.0
	player.model.rotation.y = 0.0
	await _frames(4)
	_check(rest < 0.5 and player.target == workshop.bench and player.prompt().contains("Arbeitsbank legen"), "an der Arbeitsbank („%s“)" % player.prompt(), f)
	player.interact()
	await _wait_until(func() -> bool: return bench_panel.visible, 4.0)
	_check(player.carried == null and workshop.device_root.get_child_count() > 0 and bench_devices.has(car.vehicle_id), "Gerät liegt auf der Arbeitsbank", f)
	_check(bench_panel.visible and Array(bench_panel.info.get("tests", [])).size() > 0, "Reparaturfenster: %d Prüfschritte, %d mögliche Ursachen" % [Array(bench_panel.info.get("tests", [])).size(), Array(bench_panel.info.get("faults", [])).size()], f)
	# Prüfen, Diagnose, Reparatur mit Ersatzteil aus dem Fahrzeug
	var part_before := 0
	for fa in bench_panel.info.get("faults", []):
		if str(fa.id) == fault:
			part_before = int(fa.inVehicle)
	await _bench_action("test", str(bench_panel.info.tests[0].id))
	_check(Array(bench_panel.info.tests).any(func(t: Dictionary) -> bool: return bool(t.done)), "Prüfschritt durchgeführt („%s“)" % bench_panel.status_text.left(50), f)
	await _bench_action("diagnose", fault)
	_check(str(bench_panel.info.get("diagnosis", "")) == fault, "Diagnose festgelegt (%s)" % fault, f)
	await _bench_action("repair", "")
	var part_after := -1
	for fa in bench_panel.info.get("faults", []):
		if str(fa.id) == fault:
			part_after = int(fa.inVehicle)
	_check(bool(bench_panel.info.get("solved", false)), "repariert („%s“)" % bench_panel.status_text.left(50), f)
	_check(part_before == 0 or part_after == part_before - 1, "Ersatzteil aus dem Fahrzeug verbraucht (%d → %d)" % [part_before, part_after], f)
	await _bench_action("take", "")
	_check(player.carried is DeviceItem and not bench_panel.visible and workshop.device_root.get_child_count() == 0, "Gerät von der Bank genommen", f)
	# Laderaum verlassen
	var exit_pt := workshop.to_global(Vector3(VanWorkshop.LEN - 0.6, 0, 0))
	player.place(exit_pt.x, exit_pt.z, -PI / 2.0)
	await _frames(4)
	_check(player.target == workshop.exit_door, "Hecktür von innen anvisiert („%s“)" % player.prompt(), f)
	player.interact()
	await _frames(4)
	_check(not workshop.contains(player.global_position) and player.global_position.distance_to(car.global_position) < 5.0, "Laderaum verlassen, hinter dem Fahrzeug", f)
	# zurück zur Haustür: Gerät zurückgeben, Bericht bestätigen lassen
	player.place(front.x, front.z, site.rotation.y)
	await _frames(3)
	site.interact()
	await _wait_until(func() -> bool: return visit_dialog.visible, 8.0)
	await _on_job_action("return", ticket_id, "")
	_check(player.carried == null and device_item == null, "Gerät an den Kunden zurückgegeben", f)
	_check(visit_dialog.choose_cause(ticket_id, fault), "Ursache im Bericht auswählbar", f)
	await _on_job_action("report", ticket_id, fault)
	_check(visit_dialog._status != null and visit_dialog._status.text.contains("Rechnung"), "Bericht bestätigt („%s“)" % (visit_dialog._status.text.left(60) if visit_dialog._status else ""), f)
	if CoreClient.online:
		await get_tree().create_timer(0.5).timeout
		var status := ""
		var at := ""
		for t in CoreClient.state.get("tickets", []):
			if str(t.id) == ticket_id:
				status = str(t.status)
				at = str(t.onsite.get("deviceAt", ""))
		_check(status == "geloest" and at == "zurueck", "Kern: Auftrag abgerechnet (%s, Gerät %s)" % [status, at], f)
	visit_dialog.close()
	print("WORKSHOPTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLGESCHLAGEN", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


func _autodrive(car: CompanyVehicle, limit_s: float) -> bool:
	var frames := int(limit_s * Engine.physics_ticks_per_second)
	var arrived_before := nav.calls.filter(func(c: Dictionary) -> bool: return c.fn.ends_with("arriveVehicle")).size()
	for i in frames:
		nav.autopilot(car)
		await get_tree().physics_frame
		if nav.calls.filter(func(c: Dictionary) -> bool: return c.fn.ends_with("arriveVehicle")).size() > arrived_before:
			car.throttle_override = 0.0
			car.steer_override = 0.0
			return true
	print("GPSTEST Autopilot: Zeitlimit bei (%.1f, %.1f), Rest %.0f m" % [car.global_position.x, car.global_position.z, nav.remaining])
	return false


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


## ---------------------------------------------------------------- Grafiktest (Phase 10)
func _gfxtest() -> void:
	var f: Array[String] = []
	if vehicles.is_empty():
		sync_fleet([{"id": "veh-g1", "type": "transporter", "plate": "K-NX 107", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0}, {"id": "veh-g2", "type": "servicewagen", "plate": "K-NX 114", "at": "office", "x": 18.6, "z": -1.9, "heading": -PI / 2.0}])
	for i in 5:
		await get_tree().process_frame
	var vp := get_viewport()
	# Voreinstellungen
	for p in ["low", "medium", "high", "ultra"]:
		gfx.apply_preset(p)
		apply_graphics()
		await get_tree().process_frame
		var r := GraphicsSettings.rank(gfx.schatten)
		var ok := sun.shadow_enabled == (r > 0) and is_equal_approx(sun.directional_shadow_max_distance, gfx.shadow_distance())
		ok = ok and env.ssao_enabled == gfx.ssao() and env.ssr_enabled == gfx.ssr() and env.glow_enabled == gfx.glow()
		ok = ok and is_equal_approx(player.camera.far, gfx.view_distance() + 120.0) and is_equal_approx(vp.scaling_3d_scale, gfx.aufloesung / 100.0)
		ok = ok and vp.msaa_3d == gfx.msaa() and vp.screen_space_aa == gfx.screen_space_aa() and vp.anisotropic_filtering_level == gfx.anisotropy()
		var far_ok := builder.far_nodes.is_empty() or is_equal_approx((builder.far_nodes[0] as GeometryInstance3D).visibility_range_end, gfx.view_distance() * 0.85)
		_check(ok and far_ok, "Voreinstellung %s: Schatten %s/%.0f m, SSAO %s, SSR %s, AA %s, Sichtweite %.0f m, Auflösung %d %%" % [gfx.preset, gfx.schatten, gfx.shadow_distance(), env.ssao_enabled, env.ssr_enabled, gfx.kantenglaettung, gfx.view_distance(), gfx.aufloesung], f)
		_check(vp.use_occlusion_culling, "Occlusion Culling aktiv (%s)" % gfx.preset, f)
	# G1: Ultra – Volumennebel, TAA, 4 Kaskaden bis 300 m, SSR mit 64 Schritten
	_check(env.volumetric_fog_enabled and vp.use_taa and sun.directional_shadow_mode == DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS and is_equal_approx(sun.directional_shadow_max_distance, 300.0), "Ultra: Volumennebel, TAA, 4 Schattenkaskaden bis 300 m", f)
	_check(env.ssr_max_steps == 64, "Ultra: SSR 64 Schritte", f)
	gfx.apply_preset("low")
	apply_graphics()
	_check(not env.ssao_enabled and not env.glow_enabled and not env.ssr_enabled and vp.scaling_3d_mode == Viewport.SCALING_3D_MODE_FSR and not WorldKit.use_normal_maps and vp.screen_space_aa == Viewport.SCREEN_SPACE_AA_FXAA, "Niedrig: ohne SSAO/Glühen/SSR, FXAA, FSR-1-Hochskalierung, ohne Normalkarten", f)
	# G1: TAA + Renderauflösung < 100 % → FSR 2.2 (ohne zusätzliches TAA); SMAA und MSAA einzeln
	gfx.apply_preset("high")
	gfx.set_option("aufloesung", 75)
	apply_graphics()
	_check(vp.scaling_3d_mode == Viewport.SCALING_3D_MODE_FSR2 and not vp.use_taa, "TAA bei 75 % Auflösung → FSR 2.2", f)
	gfx.set_option("kantenglaettung", "smaa")
	gfx.set_option("aufloesung", 100)
	apply_graphics()
	_check(vp.screen_space_aa == Viewport.SCREEN_SPACE_AA_SMAA and not vp.use_taa and vp.msaa_3d == Viewport.MSAA_DISABLED, "Kantenglättung SMAA", f)
	gfx.set_option("kantenglaettung", "msaa4")
	apply_graphics()
	_check(vp.msaa_3d == Viewport.MSAA_4X and vp.screen_space_aa == Viewport.SCREEN_SPACE_AA_DISABLED, "Kantenglättung MSAA 4×", f)
	# G1: Anzeige-Optionen ändern die Voreinstellung nicht; FPS-Begrenzung wirkt
	gfx.apply_preset("high")
	gfx.set_option("fps_limit", 60)
	gfx.set_option("fps_anzeige", "an")
	apply_graphics()
	_check(gfx.preset == "hoch" and Engine.max_fps == 60, "Anzeige-Optionen: FPS-Begrenzung 60, Voreinstellung bleibt", f)
	gfx.set_option("fps_limit", 0)
	gfx.set_option("fps_anzeige", "aus")
	apply_graphics()
	# G1: Himmel als Shader mit Wolken, Tonemapping
	_check(atmosphere.sky_mat.shader != null and int(atmosphere.sky_mat.get_shader_parameter("cloud_octaves")) == gfx.cloud_octaves(), "Himmel-Shader mit Wolken (%d Oktaven)" % gfx.cloud_octaves(), f)
	_check(env.tonemap_mode == Atmosphere.DEFAULT_TONEMAP, "Tonemapping %s" % ["Linear", "Reinhard", "Filmic", "ACES", "AgX"][env.tonemap_mode], f)
	# G2: Materialbibliothek – alle Textursätze vorhanden, Oberflächen mit Farbe/Normal/Rauheit, Rückfall prozedural
	_check(MaterialLibrary.missing_sets().is_empty(), "Materialbibliothek: alle %d Oberflächen mit Textursatz %s" % [MaterialLibrary.SURFACES.size(), str(MaterialLibrary.missing_sets())], f)
	var pbr_ok := 0
	for key in ["floor:carpet", "road", "walk", "ground", "roof_tile", "floor:wood", "furn_fabric:#3f4c5f"]:
		var mm := builder.kit.material(key) as StandardMaterial3D
		if mm.has_meta("pbr_set") and mm.albedo_texture is CompressedTexture2D and mm.normal_texture != null and mm.roughness_texture != null and mm.roughness == 1.0:
			pbr_ok += 1
	_check(pbr_ok == 7, "PBR-Materialien mit Farb-, Normal- und Rauheitskarte (%d/7)" % pbr_ok, f)
	var wall_flat := builder.kit.material("wall") as StandardMaterial3D
	_check(wall_flat.has_meta("pbr_set") and wall_flat.albedo_texture == null and wall_flat.normal_texture != null, "Gestrichene Wand: einfarbig mit Putzrelief", f)
	MaterialLibrary.enabled = false
	var fallback := WorldKit.make_material("road") as StandardMaterial3D
	MaterialLibrary.enabled = true
	_check(not fallback.has_meta("pbr_set") and fallback.albedo_texture is NoiseTexture2D, "Rückfall auf prozedurale Textur ohne Bibliothek", f)
	gfx.set_option("texturen", "niedrig")
	apply_graphics()
	var wall_m := builder.kit.material("wall") as StandardMaterial3D
	_check(not wall_m.normal_enabled, "Texturen Niedrig: Normalkarten auch bei PBR-Materialien aus", f)
	gfx.set_option("texturen", "hoch")
	apply_graphics()
	_check(wall_m.normal_enabled, "Texturen Hoch: Normalkarten an", f)
	# Einzeloption → benutzerdefiniert; Speichern/Laden
	gfx.apply_preset("high")
	gfx.set_option("schatten", "aus")
	gfx.set_option("verkehr", 999)  # ungültig → ignoriert
	_check(gfx.preset == "benutzerdefiniert" and gfx.schatten == "aus" and gfx.verkehr == 70, "Einzeloption ändert, ungültige Werte ignoriert", f)
	var tmp := "user://grafik_test.cfg"
	gfx.save_file(tmp)
	var g2 := GraphicsSettings.new()
	g2.load_file(tmp)
	_check(g2.to_dict() == gfx.to_dict(), "Einstellungen gespeichert und geladen (%s)" % JSON.stringify(g2.to_dict()), f)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(tmp))
	# Grafikmenü
	gfx.apply_preset("medium")
	apply_graphics()
	graphics_menu.open()
	await get_tree().process_frame
	_check(graphics_menu.visible and graphics_menu._pickers.size() == GraphicsSettings.OPTIONS.size(), "Grafikmenü mit %d Optionen" % graphics_menu._pickers.size(), f)
	graphics_menu.close()
	_check(not graphics_menu.visible, "Grafikmenü schließt", f)
	# Tag und Nacht
	atmosphere.fixed_minute = 13 * 60
	atmosphere.update_time(true)
	var day_sun := sun.light_energy
	var day_lamp := (builder.kit.material("streetlamp") as StandardMaterial3D).emission_energy_multiplier
	_check(atmosphere.night < 0.05 and atmosphere.elevation > 45.0 and day_sun > 1.0, "13:00 Tag: Sonne %.0f°, Stärke %.2f" % [atmosphere.elevation, day_sun], f)
	atmosphere.fixed_minute = 23 * 60
	atmosphere.update_time(true)
	player.set_view(Vector3(150.0, 1.65, -18.0), -PI / 2.0, 0.0)
	for i in 30:
		await get_tree().process_frame
	var lamp := (builder.kit.material("streetlamp") as StandardMaterial3D).emission_energy_multiplier
	var lit := atmosphere.pool.filter(func(l: OmniLight3D) -> bool: return l.visible).size()
	_check(atmosphere.night > 0.95 and sun.light_energy < 0.3 and lamp > day_lamp * 10.0, "23:00 Nacht: Mondlicht %.2f, Laternen leuchten (%.1f)" % [sun.light_energy, lamp], f)
	_check(lit == gfx.night_lights(), "%d echte Lichter an den nächsten Laternen" % lit, f)
	var glowing := 0
	for v in vehicles.values():
		if (v as CompanyVehicle).headlight_mat.emission_energy_multiplier > 5.0:
			glowing += 1
	_check(not vehicles.is_empty() and glowing == vehicles.size(), "Scheinwerfer/Rücklichter der Firmenfahrzeuge leuchten (%d)" % glowing, f)
	var car: CompanyVehicle = vehicles.values()[0]
	enter_vehicle(car)
	await get_tree().process_frame
	_check(car.headlights.size() == 2 and car.headlights.all(func(l: SpotLight3D) -> bool: return l.visible), "Lichtkegel am gefahrenen Fahrzeug (%s)" % car.plate, f)
	exit_vehicle()
	await get_tree().process_frame
	_check(not car.headlights[0].visible, "Lichtkegel aus nach dem Aussteigen", f)
	atmosphere.fixed_minute = 6 * 60 + 30
	atmosphere.update_time(true)
	_check(atmosphere.elevation > 0.0 and atmosphere.elevation < 20.0, "6:30 Morgendämmerung: Sonne %.0f°" % atmosphere.elevation, f)
	for v in builder.far_nodes:
		if not is_instance_valid(v):
			_check(false, "Fernobjekt gültig", f)
			break
	print("WORLDTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Leistungsmessung
## Messung an einem Blickpunkt: 45 Bilder einschwingen, 2 s messen (FPS, schlechtester Frame, CPU-Zeit je Bild,
## GPU-Zeit und CPU-Renderzeit des Viewports, Draw Calls, Dreiecke)
func _bench_measure(view_name: String, shot_dir: String) -> void:
	for i in 45:
		await get_tree().process_frame
	var frames := 0
	var t0 := Time.get_ticks_usec()
	var draws := 0.0
	var prims := 0.0
	var worst := 0.0
	var gpu := 0.0
	var rcpu := 0.0
	var vp := get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp, true)
	var last := t0
	while Time.get_ticks_usec() - t0 < 2_000_000:
		await get_tree().process_frame
		var now := Time.get_ticks_usec()
		worst = maxf(worst, float(now - last) / 1000.0)
		last = now
		frames += 1
		gpu += RenderingServer.viewport_get_measured_render_time_gpu(vp)
		rcpu += RenderingServer.viewport_get_measured_render_time_cpu(vp)
		draws = maxf(draws, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
		prims = maxf(prims, Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME))
	var fps := frames / (float(Time.get_ticks_usec() - t0) / 1_000_000.0)
	var valid := fps <= DisplayServer.screen_get_refresh_rate() + 5.0 or DisplayServer.window_get_vsync_mode() == DisplayServer.VSYNC_DISABLED
	var res := {"view": view_name, "fps": snappedf(fps, 0.1), "worst_ms": snappedf(worst, 0.1), "gpu_ms": snappedf(gpu / maxf(1.0, frames), 0.1), "render_cpu_ms": snappedf(rcpu / maxf(1.0, frames), 0.1), "draw_calls": int(draws), "triangles": int(prims), "valid": valid}
	print("BENCH %s" % JSON.stringify(res))
	if shot_dir != "":
		get_viewport().get_texture().get_image().save_png(shot_dir.path_join("%s.png" % view_name))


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
		await _bench_measure(str(v.name), shot_dir)
	# G11: weitere Szenarien (Plan Abschnitt 15) – Passanten, Wohnsiedlung, Wohnung innen, Nacht
	var scen := [
		{"name": "passanten", "pos": Vector3(103.0, 1.65, -256.8), "look": Vector3(84.0, 2.6, -251.0)},
		{"name": "siedlung", "pos": Vector3(100.0, 1.7, 110.0), "look": Vector3(122.0, 3.0, 128.0)},
		{"name": "siedlung_oben", "pos": Vector3(150.0, 45.0, 90.0), "look": Vector3(240.0, 0.0, 175.0)},
		{"name": "wohnung", "pos": Vector3(83.0, 1.6, 129.0), "look": Vector3(89.0, 1.2, 131.0), "house": "rh-b1_3-s0"},
		{"name": "nacht_strasse", "pos": Vector3(150.0, 1.65, -18.0), "look": Vector3(190.0, 2.0, -18.0), "night": true},
		{"name": "nacht_siedlung", "pos": Vector3(100.0, 1.7, 110.0), "look": Vector3(122.0, 3.0, 128.0), "night": true},
	]
	for v in scen:
		if v.has("house") and residential and residential.ok:
			residential.load_interior(str(v.house))
		if atmosphere:
			atmosphere.fixed_minute = 23.0 * 60.0 if v.get("night", false) else 11.0 * 60.0
		var yp := _look(v)
		player.set_view(v.pos, yp.x, yp.y)
		await _bench_measure(str(v.name), shot_dir)
	# Third-Person-Ansicht: Figur vor dem Eingang, Fahrzeug fahrend
	if shot_dir != "":
		player.set_flying(false)
		# Ich-Perspektive (Standard, G3): vor dem Eingang mit Fadenkreuz
		player.set_first_person(true)
		player.place(8.0, -5.5, PI * 0.8)
		player.view_pitch = -0.05
		for i in 60:
			await get_tree().process_frame
		_process(0.0)
		get_viewport().get_texture().get_image().save_png(shot_dir.path_join("ich.png"))
		player.set_first_person(false)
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
		# Grafikmenü (G1) als Bild für die Dokumentation
		graphics_menu.open()
		for i in 10:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(shot_dir.path_join("grafikmenue.png"))
		graphics_menu.close()
	var mem := Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
	print("BENCH {\"adapter\":\"%s\",\"build_ms\":%d,\"video_mem_mb\":%.0f,\"static_mem_mb\":%.0f}" % [RenderingServer.get_video_adapter_name(), builder.stats.build_ms, mem, OS.get_static_memory_usage() / 1048576.0])
	get_tree().quit(0)


## ---------------------------------------------------------------- Vegetation (G6a)
## Blickpunkte: Position, Blickziel – für Vorher/Nachher-Bilder (auch ohne Vegetationsmodul nutzbar)
const VEG_VIEWS := [
	{"name": "park_nah", "pos": Vector3(198.0, 1.65, -106.0), "look": Vector3(206.0, 2.2, -118.0)},
	{"name": "park_weg", "pos": Vector3(212.0, 1.65, -74.0), "look": Vector3(250.0, 1.0, -79.0)},
	{"name": "park_oben", "pos": Vector3(250.0, 22.0, -30.0), "look": Vector3(250.0, 0.0, -80.0)},
	{"name": "strassenbaeume", "pos": Vector3(-48.0, 1.65, -257.0), "look": Vector3(-10.0, 2.5, -254.0)},
	{"name": "vorgartenhecke", "pos": Vector3(-51.5, 1.65, -254.6), "look": Vector3(-58.0, 0.5, -252.5)},
	{"name": "firmenhecke", "pos": Vector3(9.0, 1.65, -7.5), "look": Vector3(4.5, 0.6, -1.5)},
	{"name": "laden", "pos": Vector3(86.0, 1.65, -256.0), "look": Vector3(80.4, 0.6, -252.4)},
	{"name": "wohnblock", "pos": Vector3(-40.0, 12.0, -260.0), "look": Vector3(0.0, 0.0, -215.0)},
]


## G6: Blickpunkte Stadt und Straßenraum
const CITY_VIEWS := [
	{"name": "ladenzeile", "pos": Vector3(103.0, 1.65, -256.8), "look": Vector3(84.0, 2.6, -251.0)},
	{"name": "schaufenster_nah", "pos": Vector3(86.5, 1.65, -254.3), "look": Vector3(84.0, 1.8, -252.0)},
	{"name": "fenster_nah", "pos": Vector3(-56.0, 1.65, -254.5), "look": Vector3(-52.0, 3.5, -247.0)},
	{"name": "wohnstrasse", "pos": Vector3(-45.0, 1.65, -257.0), "look": Vector3(-5.0, 3.0, -251.0)},
	{"name": "gewerbestrasse", "pos": Vector3(150.0, 1.65, -18.0), "look": Vector3(190.0, 2.0, -18.0)},
	{"name": "haltestelle", "pos": Vector3(364.5, 1.65, -258.5), "look": Vector3(370.0, 1.2, -255.0)},
	{"name": "paketstation", "pos": Vector3(206.0, 1.65, -17.0), "look": Vector3(209.0, 1.0, -22.0)},
	{"name": "ueberblick", "pos": Vector3(-20.0, 45.0, -300.0), "look": Vector3(90.0, 0.0, -200.0)},
]


func _look(v: Dictionary) -> Vector2:
	var d: Vector3 = (v.look as Vector3) - (v.pos as Vector3)
	return Vector2(atan2(-d.x, -d.z), atan2(d.y, Vector2(d.x, d.z).length()))


func _vegshots(dir: String, views: Array = VEG_VIEWS, quit := true) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	for v in views:
		var yp := _look(v)
		player.set_view(v.pos, yp.x, yp.y)
		for i in 50:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("%s.png" % v.name))
		print("VEGSHOT %s" % v.name)
	if quit:
		get_tree().quit(0)


func _vegtest() -> void:
	var f: Array[String] = []
	var veg := builder.vegetation
	await get_tree().process_frame
	var city_trees: int = builder.city.trees.size()
	var street: Dictionary = Vegetation._load_json(Vegetation.STREETSCAPE_FILE)
	# G9: dazu Bäume und Hecken der Wohnsiedlung
	var expected_trees: int = city_trees + (street.get("trees", []) as Array).size() + (veg.residential.get("trees", []) as Array).size()
	_check(veg.stats.trees == expected_trees, "alle Bäume der Weltdaten ersetzt (%d von %d)" % [veg.stats.trees, expected_trees], f)
	_check((veg.stats.tree_species as Dictionary).size() >= 5, "mindestens 5 Baumarten in der Welt (%s)" % JSON.stringify(veg.stats.tree_species), f)
	var expected_hedges: int = (builder.building.grounds.hedges as Array).size() + (street.get("frontHedges", []) as Array).size() + (veg.residential_geo.get("hedges", []) as Array).size()
	_check(veg.stats.hedges == expected_hedges, "alle Hecken ersetzt (%d von %d)" % [veg.stats.hedges, expected_hedges], f)
	_check(veg.stats.shrubs > 150 and veg.stats.beds >= 6 and veg.stats.pots > 50, "Sträucher %d, Beete %d, Töpfe %d, Kübel %d" % [veg.stats.shrubs, veg.stats.beds, veg.stats.pots, veg.stats.planters], f)
	# keine Grundkörper-Bäume/-Hecken mehr (Zylinder/Kugel/Quader „hedge“)
	var primitives := 0
	for n in builder.root.find_children("*", "MultiMeshInstance3D", true, false):
		var mm := (n as MultiMeshInstance3D).multimesh
		if mm and (mm.mesh is SphereMesh or (mm.mesh is CylinderMesh and (mm.mesh as CylinderMesh).height < 5.0)):
			primitives += 1
	_check(primitives == 0 and builder.root.find_child("batch_hedge", true, false) == null and builder.root.find_child("batch_leaf", true, false) == null, "keine Kugel-/Zylinderbäume und Heckenquader mehr", f)
	# Varianten: verschiedene Meshes je Art, keine zwei benachbarten Bäume identisch ausgerichtet
	var meshes := {}
	for t in veg.tree_list:
		meshes[(t.lod0 as MeshInstance3D).mesh] = true
	_check(meshes.size() >= 12, "%d verschiedene Baum-Meshes (LOD 0) im Einsatz" % meshes.size(), f)
	_check(veg.stats.lod0_triangles < 8000, "Baum LOD 0 höchstens %d Dreiecke (< 8000)" % veg.stats.lod0_triangles, f)
	var lod_ok := true
	for q in ["niedrig", "mittel", "hoch", "ultra"]:
		gfx.vegetation = q
		apply_graphics()
		var t0: Dictionary = veg.tree_list[0]
		var cfg: Dictionary = Vegetation.QUALITY[q]
		lod_ok = lod_ok and is_equal_approx((t0.lod0 as MeshInstance3D).visibility_range_end, cfg.lod0) and is_equal_approx((t0.lod1 as MeshInstance3D).visibility_range_begin, cfg.lod0)
		lod_ok = lod_ok and veg.grass.multimesh != null and veg.grass.multimesh.instance_count > 0
		print("WORLDTEST info  Vegetation %s: %d Grasbüschel, %d Wildpflanzen-Plätze" % [q, veg.grass.multimesh.instance_count, veg.wild.multimesh.instance_count if veg.wild.visible and veg.wild.multimesh else 0])
	_check(lod_ok, "LOD-Sichtweiten und Grasraster folgen der Stufe „Vegetation“", f)
	_check(veg.lod2_nodes.size() == meshes.size() or veg.lod2_nodes.size() >= 12, "ferne Bäume als %d MultiMeshes" % veg.lod2_nodes.size(), f)
	# Bodenmaterial ersetzt (mit Materialbibliothek)
	var ground := builder.root.find_child("batch_ground", true, false) as MeshInstance3D
	_check(not MaterialLibrary.enabled or (ground != null and ground.material_override is ShaderMaterial), "Rasenboden mit Vegetations-Shader", f)
	# Rasenmaske: Straße ohne Gras, Park mit Gras
	_check(not veg.is_lawn(0.0, -14.0) and veg.is_lawn(230.0, -100.0) and not veg.is_lawn(250.0, -100.0), "Rasenmaske: Straße und Parkweg frei, Park bewachsen", f)
	# Kollision: Baumstamm blockiert, Gras nicht
	var space := get_world_3d().direct_space_state
	var t: Dictionary = veg.tree_list[0]
	var pos: Vector3 = t.pos
	var q := PhysicsRayQueryParameters3D.create(pos + Vector3(3.0, 1.0, 0.0), pos + Vector3(-3.0, 1.0, 0.0))
	var hit := space.intersect_ray(q)
	_check(not hit.is_empty() and absf((hit.position as Vector3).x - pos.x) < 0.8, "Baumstamm hat Kollision", f)
	# Begehbarkeit am Firmeneingang (Töpfe neben der Tür)
	player.set_flying(false)
	player.place(4.5, -2.4, PI)
	var p := await _walk(PI, 1.6)
	_check(p.z > -0.6, "Firmeneingang frei begehbar (z=%.2f)" % p.z, f)
	print("WORLDTEST info  %s" % veg.summary())
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Oberfläche (G5a)
## Testzustand wie aus dem Kern (ohne Kern): Firma, Zeit, Missionen, Spielerinventar
func _ui_test_state() -> Dictionary:
	return {
		"company": {"name": "Nexus IT Systems", "money": 12345.5, "reputation": 42, "level": 3, "xp": 450},
		"time": {"day": 3, "minute": 600},
		"completedMissions": ["login"],
		"playTimeSec": 3725,
		"settings": {"mouseSensitivity": 1.0, "fov": 75, "invertY": false, "headBob": true, "volume": 0.7, "showFps": false, "timeScale": 1},
		"playerInv": {"items": [
			{"uid": "u1", "def": "taschenlampe", "qty": 1, "slot": 0},
			{"uid": "u2", "def": "bargeld", "qty": 85, "slot": 1},
		], "hotbar": ["u1", null, null, null, null], "selected": 0, "worn": [], "bag": null, "lightOn": null, "dropped": []},
	}


func _uitest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	# 1. HUD ohne Kern: Hinweis statt Werte
	_update_hud()
	_check(hud._money.text == "–" and hud._status.visible, "HUD ohne Kern: keine Werte, Hinweis „%s“" % hud._status.text, f)
	# … mit Zustand: Kapital, Stufe, Ziel = erste offene Mission
	CoreClient.state = _ui_test_state()
	_update_hud()
	var first_open: Dictionary = _missions[1] if _missions.size() > 1 else {}
	_check(hud._money.text == CoreClient.format_money(12345.5) and hud._level.text == "Stufe 3" and hud._rep.text == "42", "Firmenkarte: %s · ★ %s · %s" % [hud._money.text, hud._rep.text, hud._level.text], f)
	_check(_missions.size() >= 5 and hud._objective.visible and hud._obj_title.text == str(first_open.get("title", "?")), "Aktuelles Ziel: „%s“ (%d Missionen geladen)" % [hud._obj_title.text, _missions.size()], f)
	_check(hud._nav.visible and hud._nav_text.text.contains("Stadtplan"), "Navigationskarte im HUD", f)
	# 2. Meldungen
	var n0 := hud.toast_count()
	_on_core_event("notify", {"kind": "success", "title": "Test", "text": "Meldung angekommen"})
	_on_core_event("notify", {"kind": "warning", "text": "Zweite Meldung"})
	_check(hud.toast_count() == n0 + 2, "Meldungen oben rechts (%d)" % hud.toast_count(), f)
	_on_core_event("room:changed", {"name": "Serverraum"})
	_check(hud._banner_label.text == "Serverraum" and hud._banner_t > 0.0, "Raumbanner beim Raumwechsel", f)
	# 3. Hilfe ein/aus
	var hv := hud.help_visible
	hud.toggle_help()
	_check(hud.help_visible != hv, "H blendet die Steuerungshilfe um", f)
	hud.toggle_help()
	# 4. Pause mit Esc, Fortsetzen mit Esc
	escape()
	_check(menu.screen == "pause" and player.frozen and ui_open(), "Esc öffnet die Pause (Figur steht)", f)
	var labels: Array = menu._body.get_children().filter(func(c: Node) -> bool: return c is Button).map(func(b: Button) -> String: return b.text)
	_check(labels.size() >= 7 and str(labels).contains("Weiterspielen") and str(labels).contains("Einstellungen") and str(labels).contains("Hauptmenü"), "Pausemenü: %s" % ", ".join(labels), f)
	escape()
	_check(not menu.is_open() and not player.frozen, "Esc in der Pause spielt weiter", f)
	# 5. Einstellungen: Sichtfeld wirkt sofort
	menu.open_pause()
	menu._show("settings")
	var fov_slider := menu._body.find_child("fov", true, false) as HSlider
	_check(fov_slider != null and menu._body.find_child("invertY", true, false) != null and menu._body.find_child("timeScale", true, false) != null, "Einstellungen: Sichtfeld, Maus-Y, Spieltempo …", f)
	await menu.change_setting("fov", 92.0)
	_check(is_equal_approx(player.camera.fov, 92.0), "Sichtfeld 92° sofort übernommen", f)
	await menu.change_setting("showFps", true)
	_check(gfx.fps_anzeige == "an", "Leistungsanzeige folgt der Einstellung", f)
	await menu.change_setting("showFps", false)
	await menu.change_setting("fov", 75.0)
	escape()
	_check(menu.screen == "pause", "Esc in den Einstellungen → zurück zur Pause", f)
	menu._show("controls")
	_check(menu._body.get_child_count() > 3, "Steuerung wird angezeigt", f)
	menu.resume()
	# 6. Hauptmenü: ohne Kern kein „Neues Spiel“; Rückfrage
	menu.open_main()
	var ng := menu._body.find_child("+__Neues_Spiel", true, false) as Button
	if ng == null:
		for c in menu._body.get_children():
			if c is Button and (c as Button).text.contains("Neues Spiel"):
				ng = c
	_check(ng != null and ng.disabled, "Hauptmenü: „Neues Spiel“ ohne Kern gesperrt", f)
	menu._ask_new_game()
	_check(menu.screen == "confirm" and menu._body.find_child("Bestaetigen", true, false) != null, "Neues Spiel fragt nach (Sicherung wird erwähnt)", f)
	menu._show("main")
	menu.resume()
	# 7. Inventar (I)
	toggle_inventory()
	await get_tree().process_frame
	_check(inventory_ui.visible and player.frozen, "I öffnet das Inventar", f)
	_check(inventory_ui._grid.get_child_count() == int(inventory_ui.items_data.get("grid", 30)), "Raster mit %d Plätzen" % inventory_ui._grid.get_child_count(), f)
	var det_name := ""
	for c in inventory_ui._details.get_children():
		if c is Label and (c as Label).text == "Taschenlampe":
			det_name = c.text
	_check(det_name == "Taschenlampe", "Details: erster Gegenstand ausgewählt", f)
	_check(inventory_ui.icon("flashlight") != null and inventory_ui.icon("cash") != null, "Gegenstands-Icons (SVG) geladen", f)
	var hot1 := inventory_ui._hotbar.get_child(0) as Control
	_check(hot1 != null and hot1.tooltip_text.contains("Taschenlampe"), "Schnellzugriff 1 = Taschenlampe", f)
	var tabs := inventory_ui._tabs.get_child_count()
	_check(tabs == 1 + (inventory_ui.items_data.get("categoryOrder", []) as Array).size(), "Kategorien (%d)" % tabs, f)
	_check(is_equal_approx(inventory_ui.total_weight(CoreClient.state.playerInv), 0.25 + 85.0 * float(inventory_ui.def_of({"def": "bargeld"}).get("weight", 0.0))), "Last aus den Gegenstandsgewichten", f)
	escape()
	_check(not inventory_ui.visible and not player.frozen, "Esc schließt das Inventar", f)
	# 8. Stadtplan: Klick setzt ein Ziel
	nav.set_map_open(true)
	_check(nav.minimap.big and ui_open() and nav._map_bar.visible, "M öffnet den Stadtplan mit Leiste", f)
	await get_tree().process_frame
	nav.minimap.queue_redraw()
	await get_tree().process_frame
	var target := Vector2(150.0, -14.0)
	var back := nav.minimap.screen_to_world(nav.minimap.world_to_screen_big(target))
	_check(back.distance_to(target) < 0.01, "Stadtplan: Bildschirm ↔ Welt (%.2f m Abweichung)" % back.distance_to(target), f)
	nav.set_point_target(target)
	_check(nav.target_id == "punkt" and nav.route.size() > 1 and nav._map_target.text.contains("Markierter Punkt"), "Klick setzt Ziel „Markierter Punkt“, Route %d m" % int(nav.route_len), f)
	nav.clear_target()
	_check(nav.target_id == "" and nav.route.is_empty(), "Ziel löschen", f)
	escape()
	_check(not nav.minimap.big and not ui_open(), "Esc schließt den Stadtplan", f)
	# 9. DEV-Konsole (mit --dev)
	_check(DevConsole.available() == ("--dev" in OS.get_cmdline_user_args() or CoreClient.flavor == "dev"), "DEV-Konsole nur im DEV-Kern / mit --dev", f)
	var r: Variant = await dev_console.run("pos")
	_check(str(r).begins_with("x "), "Konsole: pos → %s" % str(r), f)
	await dev_console.run("tp park")
	_check(player.global_position.distance_to(Vector3(230, player.global_position.y, -100)) < 1.0, "Konsole: tp park", f)
	var g: Variant = await dev_console.run("geld 5")
	_check(str(g).contains("DEV-Kern"), "Konsole: Kernbefehle nur mit DEV-Kern", f)
	_check(str(await dev_console.run("hilfe")).contains("tp <ziel>"), "Konsole: hilfe", f)
	CoreClient.state = {}
	print("UITEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder der Oberfläche (Dokumentation): HUD, Hauptmenü, Pause, Einstellungen, Inventar, Stadtplan, Konsole
func _uishots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	if not CoreClient.online:
		CoreClient.state = _ui_test_state()
	player.set_flying(false)
	player.set_first_person(true)
	player.place(8.0, -5.5, PI * 0.8)
	var shots := [
		["hud", func() -> void:
			_on_core_event("notify", {"kind": "success", "title": "Auftrag abgeschlossen", "text": "Bäckerei Schmitz: Kassensystem repariert (+180 €)"})
			_on_core_event("notify", {"kind": "info", "text": "Neue Anfrage von Kanzlei Weber"})],
		["hauptmenue", func() -> void: menu.open_main()],
		["pause", func() -> void: menu.open_pause()],
		["einstellungen", func() -> void: menu._show("settings")],
		["steuerung", func() -> void: menu._show("controls")],
		["inventar", func() -> void:
			menu.close()
			toggle_inventory()],
		["stadtplan", func() -> void:
			inventory_ui.close()
			nav.set_map_open(true)
			nav.set_point_target(Vector2(250.0, -77.0))],
		["konsole", func() -> void:
			nav.set_map_open(false)
			dev_console.open()
			await dev_console.run("hilfe")],
	]
	for sh in shots:
		await (sh[1] as Callable).call()
		_ui_changed()
		for i in 40:
			await get_tree().process_frame
		_update_hud()
		await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("%s.png" % sh[0]))
		print("UISHOT %s" % sh[0])
	get_tree().quit(0)


## Oberfläche mit echtem (DEV-)Kern (npm run godot:coretest uicoretest): HUD-Werte, Besucherabfrage, Einstellungen im
## Spielstand, Inventarfenster mit Regeln des Kerns, DEV-Konsole mit Kernbefehlen, neues Spiel mit Sicherung
func _uicoretest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	_check(CoreClient.online and CoreClient.flavor == "dev", "mit dem DEV-Kern verbunden (Variante %s)" % CoreClient.flavor, f)
	_update_hud()
	var money := float(CoreClient.state.get("company", {}).get("money", 0.0))
	_check(hud._money.text == CoreClient.format_money(money) and not hud._status.visible, "HUD zeigt das Kapital des Kerns (%s)" % hud._money.text, f)
	var vr: Dictionary = await CoreClient.call_core("reception/visitors.visitorStatus", [])
	_check(vr.get("ok", false), "Besucherabfrage im Kern erreichbar (%s)" % str(vr.get("value")), f)
	# Einstellungen → Spielstand
	await menu.change_setting("fov", 88.0)
	_check(is_equal_approx(player.camera.fov, 88.0), "Sichtfeld 88° sofort übernommen (Einstellung je PC)", f)
	await menu.change_setting("timeScale", 2)
	await _wait_until(func() -> bool: return int(CoreClient.clock.get("timeScale", 1)) == 2, 3.0)
	_check(int(CoreClient.clock.get("timeScale", 1)) == 2 and menu.current_settings().timeScale == 2, "Spieltempo ×2 in der Uhr des Kerns", f)
	await menu.change_setting("timeScale", 1)
	# Inventarfenster mit Kernregeln (Tragfähigkeit, Benutzen-Bezeichnung, Verkaufspreis)
	toggle_inventory()
	await _wait_until(func() -> bool: return inventory_ui._weight_text.text.contains("/"), 3.0)
	await get_tree().create_timer(0.6).timeout
	_check(inventory_ui._cap > 0.0 and inventory_ui._weight_text.text.contains("kg"), "Tragfähigkeit vom Kern: %s" % inventory_ui._weight_text.text, f)
	var use_btn := inventory_ui._details.find_child("Benutzen", true, false) as Button
	_check(use_btn != null and not use_btn.disabled and use_btn.text != "Benutzen", "Benutzen-Schaltfläche mit Kernbezeichnung („%s“)" % (use_btn.text if use_btn else "?"), f)
	var lamp := ""
	for e in CoreClient.state.get("playerInv", {}).get("items", []):
		if str(e.def) == "taschenlampe":
			lamp = str(e.uid)
	inventory_ui._act("inventory/inventory.assignHotbar", [2, lamp])
	await _wait_until(func() -> bool: return (CoreClient.state.get("playerInv", {}).get("hotbar", []) as Array).find(lamp) == 2, 3.0)
	await get_tree().process_frame
	_check((inventory_ui._hotbar.get_child(2) as Control).tooltip_text.contains("Taschenlampe"), "Schnellzugriff 3 belegt – Fenster aktualisiert sich", f)
	toggle_inventory()
	# DEV-Konsole mit Kernbefehlen
	var r: Variant = await dev_console.run("geld 54321")
	await _wait_until(func() -> bool: return is_equal_approx(float(CoreClient.state.get("company", {}).get("money", 0.0)), 54321.0), 3.0)
	_check(is_equal_approx(float(CoreClient.state.get("company", {}).get("money", 0.0)), 54321.0), "Konsole: geld 54321 → %s" % str(r), f)
	r = await dev_console.run("zeit 14:30")
	await _wait_until(func() -> bool: return int(CoreClient.clock.get("minute", 0)) >= 870, 3.0)
	_check(int(CoreClient.state.get("time", {}).get("minute", 0)) >= 870, "Konsole: zeit 14:30", f)
	# G12: Spielstand exportieren → Kapital ändern → importieren stellt den Stand wieder her
	var exp_path := OS.get_user_data_dir().path_join("uicoretest_export.json")
	var e1: String = await menu.export_save(exp_path)
	var money_before := float(CoreClient.state.get("company", {}).get("money", 0.0))
	await dev_console.run("geld 777")
	await _wait_until(func() -> bool: return is_equal_approx(float(CoreClient.state.get("company", {}).get("money", 0.0)), 777.0), 4.0)
	var e2: String = await menu.import_save(exp_path)
	await _wait_until(func() -> bool: return is_equal_approx(float(CoreClient.state.get("company", {}).get("money", 0.0)), money_before), 4.0)
	_check(e1 == "" and e2 == "" and FileAccess.file_exists(exp_path) and is_equal_approx(float(CoreClient.state.get("company", {}).get("money", 0.0)), money_before), "Spielstand exportiert und wieder importiert (Kapital %s)" % CoreClient.format_money(money_before), f)
	DirAccess.remove_absolute(exp_path)
	# Neues Spiel: alter Stand als Sicherung, Figur am Firmeneingang
	player.place(150.0, -18.0, 0.0)
	menu.open_main()
	menu._ask_new_game()
	await menu._new_game()
	await _wait_until(func() -> bool: return float(CoreClient.state.get("company", {}).get("money", 0.0)) != 54321.0, 4.0)
	var sp: Dictionary = builder.building.grounds.spawn
	_check(float(CoreClient.state.get("company", {}).get("money", 0.0)) != 54321.0 and int(CoreClient.state.get("time", {}).get("day", 0)) == 1, "Neues Spiel aus dem Hauptmenü (Kapital %s)" % CoreClient.format_money(float(CoreClient.state.get("company", {}).get("money", 0.0))), f)
	_check(Vector2(player.global_position.x - float(sp.x), player.global_position.z - float(sp.z)).length() < 1.0, "Figur steht am Firmeneingang", f)
	_check(not menu.is_open(), "Menü nach neuem Spiel geschlossen", f)
	print("UICORETEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Stadt und Straßenraum (G6)
func _citytest() -> void:
	var f: Array[String] = []
	await get_tree().process_frame
	var fk: Dictionary = builder.facades.stats if builder.facades else {}
	var non_hall := 0
	for bd in builder.city.buildings:
		if str(bd.type) != "halle":
			non_hall += 1
	for p in builder.city.plots:
		if str(p.template) != "lager":
			non_hall += 1
	_check(int(fk.get("buildings", 0)) == non_hall, "Fassaden-Bausatz für alle Gebäude außer Hallen (%d von %d)" % [int(fk.get("buildings", 0)), non_hall], f)
	_check(int(fk.get("windows", 0)) > 4000, "%d Fenster mit Laibung, Rahmen und Raumtiefe" % int(fk.get("windows", 0)), f)
	var shops: int = (builder.street.get("shopfronts", []) as Array).size()
	_check(int(fk.get("shops", 0)) == shops, "alle Schaufenster (%d von %d)" % [int(fk.get("shops", 0)), shops], f)
	var halls := (builder.city.buildings as Array).filter(func(b: Dictionary) -> bool: return str(b.type) == "halle").size()
	_check(int(fk.get("doors", 0)) > 50 and int(fk.get("balconies", 0)) > 50 and int(fk.get("gates", 0)) == halls, "Haustüren %d, Balkone %d, Hallentore %d" % [int(fk.get("doors", 0)), int(fk.get("balconies", 0)), int(fk.get("gates", 0))], f)
	# LOD: je Block Nah- und Fernteile mit sich überlappenden Sichtweiten
	var near: Array = builder.facade_nodes.near
	var far: Array = builder.facade_nodes.far
	var lod_ok := not near.is_empty() and not far.is_empty()
	for n in near:
		lod_ok = lod_ok and (n as GeometryInstance3D).visibility_range_end > 100.0
	for n in far:
		lod_ok = lod_ok and (n as GeometryInstance3D).visibility_range_begin > 100.0
	_check(lod_ok, "Fassaden-LOD: %d Nah- und %d Fern-Meshes je Block" % [near.size(), far.size()], f)
	var labels := builder.facade_nodes.labels as Array
	var shop_names := labels.filter(func(l: Label3D) -> bool: return l.font_size == 64).size()
	_check(shop_names == shops, "Ladenschilder (%d)" % shop_names, f)
	# Straßenraum
	var ss: Dictionary = builder.streetscape.stats
	var furn := (builder.street.get("furniture", []) as Array).filter(func(it: Dictionary) -> bool: return str(it.kind) != "planter").size()
	_check(int(ss.furniture) == furn, "Straßenmöbel (%d von %d, Pflanzkübel aus G6a)" % [int(ss.furniture), furn], f)
	_check(int(ss.signs) > 100 and int(ss.decals) == (builder.street.get("roadDetails", []) as Array).size(), "Verkehrszeichen %d, Schachtdeckel/Abläufe %d" % [int(ss.signs), int(ss.decals)], f)
	_check(int(ss.lots) == (builder.street.get("parkingLots", []) as Array).size() and int(ss.background) == (builder.street.get("background", []) as Array).size(), "Parkplätze %d, Hintergrundgebäude %d" % [int(ss.lots), int(ss.background)], f)
	_check(int(ss.multimeshes) < 130, "Möbel als %d MultiMeshes (Variante × 256-m-Kachel)" % int(ss.multimeshes), f)
	# Kollision: Bank und Paketstation blockieren
	var space := get_world_3d().direct_space_state
	var bench: Dictionary = {}
	for it in builder.street.get("furniture", []):
		if str(it.kind) == "bench":
			bench = it
			break
	var bp := Vector3(float(bench.x), 0.5, float(bench.z))
	var hit := space.intersect_ray(PhysicsRayQueryParameters3D.create(bp + Vector3(3, 0, 0), bp - Vector3(3, 0, 0)))
	var hit2 := space.intersect_ray(PhysicsRayQueryParameters3D.create(bp + Vector3(0, 0, 3), bp - Vector3(0, 0, 3)))
	_check(not hit.is_empty() or not hit2.is_empty(), "Bank hat Kollision", f)
	var ps: Dictionary = builder.street.get("parcelStation", {})
	var pp := Vector3(float(ps.x), 1.0, float(ps.z))
	_check(not space.intersect_ray(PhysicsRayQueryParameters3D.create(pp + Vector3(0, 0, 3), pp)).is_empty(), "Paketstation steht mit Kollision", f)
	# Nacht: Fenster/Schaufenster bekommen den Nachtwert
	_on_night_changed(1.0)
	_check(is_equal_approx(city_night, 1.0), "Nachtwert an Fenster und Schaufenster", f)
	_on_night_changed(0.0)
	# Gebäude blockieren weiterhin (Kollision unverändert)
	var bd0: Dictionary = builder.city.buildings[0]
	var c0 := Vector3((float(bd0.rect.minX) + float(bd0.rect.maxX)) / 2.0, 1.0, (float(bd0.rect.minZ) + float(bd0.rect.maxZ)) / 2.0)
	_check(not space.intersect_ray(PhysicsRayQueryParameters3D.create(c0 + Vector3(0, 0, -40), c0)).is_empty(), "Stadtgebäude blockieren", f)
	print("WORLDTEST info  Fassaden %s · Straßenraum %s" % [JSON.stringify(fk), JSON.stringify(ss)])
	print("CITYTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## ---------------------------------------------------------------- Fahrzeuge (G7)
const CAR_VIEWS := [
	{"name": "firmenparkplatz", "pos": Vector3(24.0, 2.2, -9.5), "look": Vector3(15.0, 0.6, -1.8)},
	{"name": "kreuzung", "pos": Vector3(196.0, 1.65, -144.0), "look": Vector3(184.0, 0.8, -136.0)},
	{"name": "parkende_autos", "pos": Vector3(-43.0, 1.65, -255.8), "look": Vector3(-49.0, 0.6, -249.0)},
	{"name": "auto_nah", "pos": Vector3(-46.6, 1.2, -253.2), "look": Vector3(-48.7, 0.6, -250.0)},
	{"name": "gewerbestrasse", "pos": Vector3(150.0, 1.65, -18.0), "look": Vector3(190.0, 1.0, -14.0)},
]


func _carshots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	if CoreClient.state.get("fleet", {}).get("vehicles", []).is_empty():
		sync_fleet([{"id": "veh-b1", "type": "transporter", "plate": "K-NX 107", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0}, {"id": "veh-b2", "type": "servicewagen", "plate": "K-NX 114", "at": "office", "x": 18.6, "z": -1.9, "heading": -PI / 2.0}, {"id": "veh-b3", "type": "it-transporter", "plate": "K-NX 121", "at": "office", "x": 9.6, "z": -1.9, "heading": -PI / 2.0}])
	for i in 90:
		await get_tree().physics_frame
	await _vegshots(dir, CAR_VIEWS, false)
	# Fahren: Verfolgerkamera und Ich-Perspektive (Fahrersitz)
	player.set_flying(false)
	var car: CompanyVehicle = vehicles.values()[0]
	enter_vehicle(car)
	car.place(60.0, -12.0, -PI / 2.0)
	car.use_override = true
	car.throttle_override = 0.5
	for i in 150:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(dir.path_join("fahrt_verfolger.png"))
	car.toggle_view()
	for i in 30:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(dir.path_join("fahrt_cockpit.png"))
	print("VEGSHOT fahrt")
	get_tree().quit(0)


## Fahrzeuge (G7): Modelle aus dem Generator, Detailstufen, Firmenwagen, Ich-Perspektive im Fahrzeug
func _cartest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var lib := CarLibrary.shared()
	_check(lib.ok and (lib.index.classes as Dictionary).size() == 10, "Fahrzeugmodelle geladen (%d Klassen, Prüfsumme %s)" % [(lib.index.get("classes", {}) as Dictionary).size(), str(lib.index.get("checksum", "?"))], f)
	var nm := lib.near_meshes("limousine")
	_check(nm.has("paint") and nm.has("glass") and nm.has("dark") and nm.has("head") and nm.has("tail") and nm.has("plate"), "Detailmodell mit Lack, Glas, Innenraum, Lichtern, Kennzeichen", f)
	var tris := 0
	for g in nm.values():
		tris += (g as ArrayMesh).surface_get_array_len(0) / 3
	var far_tris := (lib.far_meshes("limousine").body as ArrayMesh).surface_get_array_len(0) / 3
	var proxy_tris := lib.proxy_mesh("limousine").surface_get_array_len(0) / 3
	_check(tris > 3000 and far_tris < tris / 3 and proxy_tris < 120, "Detailstufen: %d / %d / %d Dreiecke" % [tris, far_tris, proxy_tris], f)
	# Verkehr: verschiedene Klassen und Farben
	var classes := {}
	var colors := {}
	for c in traffic.cars:
		classes[c.cls] = true
		colors[c.color.to_html()] = true
	_check(classes.size() >= 6 and colors.size() >= 5, "Verkehr: %d Klassen, %d Lackfarben" % [classes.size(), colors.size()], f)
	var parked: int = (builder.street.get("parkedCars", []) as Array).size()
	_check(traffic.parked_fleet != null and traffic.parked_fleet.slots.size() == parked, "geparkte Autos als Modelle (%d)" % parked, f)
	# Detailstufen nach Entfernung: Kamera auf ein geparktes Auto
	var pc: Dictionary = builder.street.parkedCars[0]
	player.set_view(Vector3(float(pc.x) + 3.0, 1.6, float(pc.z) + 3.0), 0.0, 0.0)
	for i in 4:
		await get_tree().process_frame
	var d: Dictionary = traffic.parked_fleet.drawn
	_check(int(d.near) >= 1 and int(d.wheels) == int(d.near) * 4 and int(d.proxy) > 50, "nah Detailmodell mit Rädern (%d), fern Stellvertreter (%d), dazwischen %d" % [int(d.near), int(d.proxy), int(d.far)], f)
	# Federung/Bremslicht/Blinker: Verzögerung → Bremslicht, Abbiegen → Blinker
	var fl := CarFleet.new()
	add_child(fl)
	var id := fl.add("kombi", Color.RED)
	fl.build()
	for i in 30:
		fl.set_pose(id, Vector2(0, 0), 0.0, 8.0, -4.0, 0.0, true, 1, 1.0 / 60.0, Vector2.ZERO)
	fl.commit(0.2)
	var s: CarFleet.Slot = fl.slots[id]
	_check(s.pitch > 0.01 and s.brake, "Federung: Bremsen nickt nach vorn (%.3f rad), Bremslicht an" % s.pitch, f)
	_check(s.ind == 1 or s.ind == 0, "Blinker links (taktet)", f)
	fl.queue_free()
	# Firmenwagen: Modell der Klasse, Räder an den Radpositionen der Klasse, Ich-Perspektive mit V
	sync_fleet([{"id": "veh-t1", "type": "it-transporter", "plate": "K-NX 121", "at": "office", "x": 12.6, "z": -1.9, "heading": -PI / 2.0}])
	for i in 30:
		await get_tree().physics_frame
	var car: CompanyVehicle = vehicles.get("veh-t1")
	_check(car != null and car.cls == "kastenwagen" and car.model.get_child_count() >= 8, "IT-Werkstattwagen als Lieferwagen-Modell (%d Teile)" % (car.model.get_child_count() if car else 0), f)
	var wheels := car.find_children("*", "VehicleWheel3D", false, false)
	var spec_wheels := lib.wheels_of("kastenwagen")
	var wheel_ok := wheels.size() == 4
	for w in wheels:
		var near_one := spec_wheels.any(func(e: Dictionary) -> bool: return absf(float(e.x) - (w as VehicleWheel3D).position.x) < 0.01 and absf(float(e.z) - (w as VehicleWheel3D).position.z) < 0.01)
		wheel_ok = wheel_ok and near_one and (w as Node).get_child_count() == 2
	_check(wheel_ok, "Räder an den Radpositionen der Klasse, Reifen und Felge", f)
	player.set_flying(false)
	enter_vehicle(car)
	await get_tree().process_frame
	_check(car.chase.current, "Einsteigen: Verfolgerkamera", f)
	var ev := InputEventKey.new()
	ev.keycode = KEY_V
	ev.pressed = true
	_unhandled_input(ev)
	await get_tree().process_frame
	_check(car.cockpit.current and car.cockpit_view, "V: Ich-Perspektive auf dem Fahrersitz", f)
	var eye := car.cockpit.position
	_check(eye.x > 0.1 and eye.y > 0.4 and absf(eye.z) < float(car.def.length) / 2.0, "Augenpunkt im Fahrzeug, Fahrerseite (%.2f, %.2f, %.2f)" % [eye.x, eye.y, eye.z], f)
	_unhandled_input(ev)
	await get_tree().process_frame
	_check(car.chase.current and not car.cockpit_view, "V: zurück zur Verfolgerkamera", f)
	exit_vehicle()
	print("CARTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Menschen (G8): Modell, Köpfe, Gesichter, Gesten, Passanten, Bänke, Personal, Besucher, NPC-Detailstufen
func _peopletest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var hb := HumanBody.shared()
	var loops := 0
	var probe := Human.create({"figure": "m"}, 1)
	add_child(probe)
	for c in HumanBody.CLIPS:
		if probe.anim.has_animation(c) and probe.anim.get_animation(c).loop_mode == Animation.LOOP_LINEAR:
			loops += 1
	_check(hb.ok and hb.bone_names.size() == 53 and loops == HumanBody.CLIPS.size(), "Menschenmodell: %d Knochen, %d/%d Bewegungen als Schleife, Höhe %.2f m" % [hb.bone_names.size(), loops, HumanBody.CLIPS.size(), hb.height], f)
	var regions := {}
	var custom: PackedFloat32Array = hb.mesh.surface_get_arrays(0)[Mesh.ARRAY_CUSTOM0]
	for i in range(3, custom.size(), 4):
		regions[int(custom[i])] = true
	_check(regions.size() == 10 and hb.belt_y > 0.8 and hb.belt_y < 1.2 and hb.head_height > 0.2, "Körperregionen (%d) für Kleidung, Gürtel bei %.2f m, Kopfhöhe %.2f m" % [regions.size(), hb.belt_y, hb.head_height], f)
	# Köpfe: Frisuren/Bärte/Brillen/Kopfbedeckungen ergeben verschiedene Meshes, gleiche Köpfe werden geteilt
	var data := Human.people_data()
	var walkers_d: Array = data.crowd.walkers
	var heads := {}
	var tris := 0
	for w in walkers_d:
		var m := HeadBuilder.head_mesh(w.look, Human.skin_tones())
		heads[m.get_instance_id()] = true
		tris = maxi(tris, m.surface_get_array_len(0) / 3)
	var same := HeadBuilder.head_mesh(walkers_d[0].look, Human.skin_tones()) == HeadBuilder.head_mesh(walkers_d[0].look, Human.skin_tones())
	_check(heads.size() >= 20 and same and tris < 6000, "Köpfe aus dem Baukasten: %d verschiedene für %d Passanten, max. %d Dreiecke" % [heads.size(), walkers_d.size(), tris], f)
	# Körperbau: schlank/weiblich, rundlich → unterschiedliche Knochenskalierung
	var slim := Human.create({"figure": "w", "body": "schlank"}, 2)
	var round_h := Human.create({"figure": "m", "body": "rundlich"}, 3)
	add_child(slim)
	add_child(round_h)
	# wirksame Brustbreite = Produkt der Skalierungen entlang der Kette Becken → Brust (Kinder werden ausgeglichen)
	var chain := func(h: Human) -> Vector3:
		var v := Vector3.ONE
		for bn in ["DEF-hips", "DEF-spine.001", "DEF-spine.002", "DEF-spine.003"]:
			v *= h.poser.scales.get(h.poser.bone(bn), Vector3.ONE) as Vector3
		return v
	var chest_s: Vector3 = chain.call(slim)
	var chest_r: Vector3 = chain.call(round_h)
	var tk := 0.84 if Human.style() == "toon" else 1.0     # Stil „toon“: alle Oberkörper schmaler
	_check(chest_s.x < 0.85 * tk and chest_r.x > 1.05 * tk, "Körperbau über Knochen: Brust schlank/weiblich %.2f, rundlich %.2f" % [chest_s.x, chest_r.x], f)
	# Gesten: Telefonieren hebt die rechte Hand ans Ohr, Telefon sichtbar; Mimik und Lidschlag
	probe.position = Vector3(500, 0, 500)
	probe.set_motion("stehen", "telefonieren")
	probe.expression = "gluecklich"
	for i in 40:
		probe.update(1.0 / 30.0)
		await get_tree().process_frame
	var hand_y := probe.hand_r.y - probe.global_position.y
	var hand_l := probe.hand_l.y - probe.global_position.y
	_check(hand_y > 1.3 and hand_l < 1.1 and probe._phone.visible, "Geste Telefonieren: rechte Hand auf %.2f m (links %.2f m), Telefon in der Hand" % [hand_y, hand_l], f)
	var fp: Vector4 = probe.face.get_instance_shader_parameter("f_params")
	_check(int(fp.w) == 1 and probe.current_clip == "Idle", "Mimik fröhlich im Gesichts-Shader, Grundbewegung Stehen", f)
	var blinked := false
	var mouth := false
	for i in 150:
		probe.update(1.0 / 30.0)
		var st: Vector2 = probe.face.get_instance_shader_parameter("f_state")
		blinked = blinked or st.x > 0.5
		mouth = mouth or st.y > 0.5
	_check(blinked and mouth, "Lidschlag und Mund beim Telefonieren", f)
	# Gehen: Tempo an die Geschwindigkeit angepasst (kein Rutschen)
	probe.set_motion("gehen", "")
	probe.speed = 1.35 * 1.2
	probe.update(0.1)
	_check(probe.current_clip == "Walk" and absf(probe.anim.speed_scale - 1.2) < 0.01, "Gehen: Animation mit Tempo %.2f× (Schrittweite passt zur Geschwindigkeit)" % probe.anim.speed_scale, f)
	for h in [probe, slim, round_h]:
		h.queue_free()
	# Passanten: Anzahl, eigenes Aussehen, Gehwege, Bewegung
	var ped := pedestrians
	player.place(40.0, -20.0, 0.0)
	await _frames(5)
	_check(ped.walkers.size() == ped.wanted and ped.wanted == gfx.passanten, "%d Passanten (Grafik „%s“)" % [ped.walkers.size(), gfx.preset], f)
	var keys := {}
	for w in ped.walkers:
		keys[JSON.stringify(w.human.look)] = true
	_check(keys.size() == ped.walkers.size(), "jede Figur mit eigenem Aussehen (%d verschiedene)" % keys.size(), f)
	var start := {}
	for w in ped.walkers:
		start[w] = Vector2(w.agent.x, w.agent.z)
	var worst := INF
	var front_max := 0
	var frames := 0
	var spent := 0
	while frames < 360:
		var u0 := Time.get_ticks_usec()
		await get_tree().process_frame
		spent += Time.get_ticks_usec() - u0
		frames += 1
		front_max = maxi(front_max, ped.sim.company_front_count())
		if frames % 30 == 0:
			for w in ped.walkers:
				worst = minf(worst, ped.sim.obstacle_clearance(w.agent))
	var moved := 0
	for w in ped.walkers:
		if Vector2(w.agent.x, w.agent.z).distance_to(start[w]) > 2.0:
			moved += 1
	_check(moved >= ped.walkers.size() * 0.7, "Passanten bewegen sich (%d/%d mehr als 2 m)" % [moved, ped.walkers.size()], f)
	_check(worst > ped.sim.agent_r - 0.08, "Abstand zu Hindernissen ≥ %.2f m (Laternen, Bänke, Bäume, Gebäude)" % worst, f)
	_check(front_max <= 2, "vor dem Firmengelände höchstens zwei Passanten (max. %d)" % front_max, f)
	var on_walk := 0
	for w in ped.walkers:
		var a := w.agent
		if absf(w.human.position.y - ped.ground(a.x, a.z)) < 0.05:
			on_walk += 1
	_check(on_walk == ped.walkers.size(), "Figuren stehen auf Gehweg-/Fahrbahnhöhe (%d/%d)" % [on_walk, ped.walkers.size()], f)
	# Detailstufen: Schatten nur nah
	var near_sh := 0
	var far_sh := 0
	for w in ped.walkers:
		var d := Vector2(w.agent.x - player.global_position.x, w.agent.z - player.global_position.z).length()
		if d < 30.0 and w.human._shadows:
			near_sh += 1
		if d > 34.0 and w.human._shadows:
			far_sh += 1
	_check(far_sh == 0, "Schatten nur in der Nähe (%d nah mit Schatten, %d fern)" % [near_sh, far_sh], f)
	# Zebrastreifen: ein Passant auf der Fahrbahn ist Hindernis für den Verkehr
	var crossing := 0
	for w in ped.walkers:
		if w.agent.crossing:
			crossing += 1
	_check(ped.sim.crossing_obstacles().size() == crossing, "überquerende Passanten sind Hindernisse für den Verkehr (%d gerade auf der Fahrbahn)" % crossing, f)
	# Bänke: feste Figuren sitzen
	var sitting := 0
	for s in ped.sitters:
		player.place(s.pos.x + 2.0, s.pos.y + 2.0, 0.0)
		var hs: Human = s.human
		if await _wait_until(func() -> bool: return hs.current_clip.begins_with("Sitting"), 2.0):
			sitting += 1
	_check(ped.sitters.size() >= 2 and sitting == ped.sitters.size(), "%d Figuren sitzen auf Bänken (nicht vor der Firma)" % ped.sitters.size(), f)
	# Grafikoption: Anzahl ändert sich sofort
	gfx.set_option("passanten", 8)
	apply_graphics()
	await _frames(2)
	_check(ped.walkers.size() == 8, "Grafikoption „Passanten“ wirkt sofort (%d)" % ped.walkers.size(), f)
	var per_frame := float(spent) / frames / 1000.0
	# Kundenfiguren: Menschen mit Aussehen aus dem Hauptspiel
	var site_looks := {}
	for s in sites.values():
		site_looks[(s as CustomerSite).look_key] = (s as CustomerSite).human != null
	_check(site_looks.size() == sites.size() and not site_looks.values().has(false), "%d Kunden als Menschen mit eigenem Aussehen" % site_looks.size(), f)
	# Personal und Besucher aus dem Spielstand (Kern ersetzt)
	fake_core = func(fn: String, _args: Array) -> Dictionary:
		if fn == "core.looks":
			return {"ok": true, "value": {"employees": {"e1": walkers_d[3].look, "e2": walkers_d[4].look, "e3": walkers_d[5].look}, "visitors": {"v1": walkers_d[6].look}}}
		return {"ok": false, "value": null}
	CoreClient.state = {"company": {"employees": [
		{"id": "e1", "name": "Lena", "seat": 0, "roleId": "it", "shirt": "#2f5fa8", "morale": 80, "stats": {"done": 3}},
		{"id": "e2", "name": "Tom", "seat": 5, "roleId": "support", "shirt": "#3f7a4a", "morale": 30, "stats": {"done": 1}},
		{"id": "e3", "name": "Ali", "seat": 1, "roleId": "it", "shirt": "#b23a32", "morale": 60, "training": true, "stats": {"done": 0}}]},
		"visitors": {"list": [{"id": "v1", "customerId": "c1", "status": "wartet", "leaveAt": 600}]}, "time": {"day": 1, "minute": 560}}
	await office_people.sync(CoreClient.state)
	await _frames(2)
	var seats: Array = data.staff.seats
	var e1: Human = office_people.staff.get("e1", {}).get("human")
	var e2: Human = office_people.staff.get("e2", {}).get("human")
	_check(office_people.staff.size() == 2 and e1 != null and e2 != null and e1.position.distance_to(Vector3(seats[0][0], 0, seats[0][1])) < 0.01 and e2.position.distance_to(Vector3(seats[5][0], 0, seats[5][1])) < 0.01, "Personal am eigenen Platz (Stammbüro + Anbau), Weiterbildung nicht am Platz", f)
	_check(e1 != null and e1.look == walkers_d[3].look and e1.current_clip.begins_with("Sitting"), "Aussehen vom Kern (core.looks), Mitarbeiter sitzen", f)
	var acts := {}
	for t in 200:
		acts[OfficePeople.employee_activity(3.3, t * 9.0, "support", 50, false).action] = true
	_check(acts.has("tippen") and acts.has("telefonieren") and acts.has("nachdenken"), "Tagesablauf am Schreibtisch: %s" % ", ".join(acts.keys()), f)
	# Besucher: wartet → vom Gehweg vor die Tür; empfang → durch die Schiebetür zur Theke
	player.place(1.5, 8.0, 0.0)
	var vis_ok := await _wait_until(func() -> bool: return office_people.visitor != null and office_people._v_node == "doorOut", 12.0)
	_check(vis_ok, "Besucher kommt vom Gehweg vor die Eingangstür", f)
	(CoreClient.state.visitors.list[0] as Dictionary).status = "empfang"
	var at_counter := await _wait_until(func() -> bool: return office_people._v_node == "counter" and office_people._v_path.is_empty(), 15.0)
	_check(at_counter and office_people.visitor != null and office_people.visitor.position.distance_to(Vector3(6.15, 0, 4.2)) < 0.1, "Besucher geht durch die Schiebetür zur Empfangstheke", f)
	(CoreClient.state.visitors.list[0] as Dictionary).status = "abgewiesen"
	var gone := await _wait_until(func() -> bool: return office_people.visitor == null, 20.0)
	_check(gone, "abgewiesener Besucher geht wieder", f)
	fake_core = Callable()
	print("[Menschen] Bildzeit headless mit Passanten: %.2f ms" % per_frame)
	print("PEOPLETEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder der Menschen (G8): Gehweg, Nahaufnahme, Bank, Büro, Empfang, Kunde an der Tür
func _peopleshots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	var data := Human.people_data()
	var wl: Array = data.crowd.walkers
	if not CoreClient.online:
		fake_core = func(fn: String, _args: Array) -> Dictionary:
			if fn == "core.looks":
				return {"ok": true, "value": {"employees": {"e1": wl[2].look, "e2": wl[6].look, "e3": wl[19].look, "e4": wl[21].look}, "visitors": {"v1": wl[17].look}}}
			return {"ok": false, "value": null}
		CoreClient.state = {"company": {"employees": [
			{"id": "e1", "name": "Jonas", "seat": 0, "roleId": "it", "shirt": "#2f5fa8", "morale": 80, "stats": {"done": 3}},
			{"id": "e2", "name": "Lena", "seat": 1, "roleId": "support", "shirt": "#3f7a4a", "morale": 55, "stats": {"done": 1}},
			{"id": "e3", "name": "Mia", "seat": 2, "roleId": "it", "shirt": "#b23a32", "morale": 70, "stats": {"done": 0}},
			{"id": "e4", "name": "Ali", "seat": 3, "roleId": "hardware", "shirt": "#e07a2c", "morale": 35, "stats": {"done": 0}}]},
			"visitors": {"list": [{"id": "v1", "customerId": "c1", "status": "empfang", "leaveAt": 99999}]}, "time": {"day": 1, "minute": 600}}
		await office_people.sync(CoreClient.state)
	var shot := func(name: String, pos: Vector3, look: Vector3, frames := 30) -> void:
		var yp := _look({"pos": pos, "look": look})
		player.set_view(pos, yp.x, yp.y)
		for i in frames:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("%s.png" % name))
		print("VEGSHOT %s" % name)
	# Gehweg der Gewerbestraße: alle Passanten in die Nähe holen und laufen lassen
	var cam := Vector3(150.0, 1.65, -18.5)
	player.set_view(cam, 0.0, 0.0)
	for w in pedestrians.walkers:
		pedestrians.sim.relocate(w.agent, 168.0, -16.0, 3.0, 28.0)
	for i in 120:
		await get_tree().process_frame
	await shot.call("gehweg", cam, Vector3(178.0, 1.2, -15.5), 5)
	# Nahaufnahme: Passant am nächsten zur Kamera, von vorn
	var best: Pedestrians.Walker = null
	var bd := INF
	for w in pedestrians.walkers:
		var d := Vector2(w.agent.x - 160.0, w.agent.z + 16.0).length()
		if d < bd:
			bd = d
			best = w
	if best:
		best.agent.state = "idle"
		best.agent.timer = 30.0
		best.activity = {"action": "handy"}
		for i in 30:
			await get_tree().process_frame
		var hp := best.human.global_position
		var fwd := -best.human.global_transform.basis.z
		await shot.call("passant_nah", hp + fwd * 1.6 + Vector3(0.4, 1.6, 0.0), hp + Vector3(0, 1.45, 0), 10)
	# Bank: feste Figur
	if not pedestrians.sitters.is_empty():
		var s: Pedestrians.Sitter = pedestrians.sitters[0]
		var sp := Vector3(s.pos.x, 0.0, s.pos.y)
		var sf := Vector3(-sin(s.yaw), 0, -cos(s.yaw))
		await shot.call("bank", sp + sf * 2.2 + Vector3(0.6, 1.4, 0.0), sp + Vector3(0, 0.9, 0), 40)
	# Büro (Personal) und Empfang (Besucher)
	await shot.call("buero", Vector3(10.2, 1.75, 15.6), Vector3(7.8, 0.85, 12.8), 60)
	await shot.call("buero_nah", Vector3(8.3, 1.45, 15.0), Vector3(7.3, 1.05, 13.9), 30)
	await shot.call("empfang", Vector3(4.0, 1.7, 6.3), Vector3(6.15, 1.1, 4.2), 40)
	# Kunde an der Haustür (klingeln, Tür öffnet)
	if not sites.is_empty():
		var site: CustomerSite = sites.values()[0]
		player.place(site.global_position.x + site.global_transform.basis.z.x * 2.5, site.global_position.z + site.global_transform.basis.z.z * 2.5, 0.0)
		site.ring()
		for i in 200:
			await get_tree().process_frame
			if site.is_open():
				break
		await shot.call("kunde_tuer", site.to_global(Vector3(0.5, 1.65, 2.6)), site.to_global(Vector3(0.0, 1.4, 0.3)), 20)
	fake_core = Callable()
	get_tree().quit(0)


## ---------------------------------------------------------------- Wohnsiedlung (G9)
const RES_VIEWS := [
	{"name": "siedlung_strasse", "pos": Vector3(100.0, 1.7, 110.0), "look": Vector3(122.0, 3.0, 128.0)},
	{"name": "siedlung_efh", "pos": Vector3(86.0, 1.7, 112.0), "look": Vector3(86.0, 3.5, 126.0)},
	{"name": "siedlung_hof", "pos": Vector3(128.0, 1.7, 160.0), "look": Vector3(140.0, 1.0, 185.0)},
	{"name": "siedlung_ueberblick", "pos": Vector3(150.0, 45.0, 90.0), "look": Vector3(240.0, 0.0, 175.0)},
	{"name": "siedlung_mfh", "pos": Vector3(250.0, 1.7, 110.0), "look": Vector3(262.0, 4.0, 126.0)},
]


## Bilder der Wohnsiedlung (Tag/Nacht je nach --time); ohne Kern: Licht in einem Teil der Räume (Darstellung)
func _resshots(dir: String) -> void:
	if not CoreClient.online and residential.ok:
		var rng := RandomNumberGenerator.new()
		rng.seed = 7
		var ls := ""
		var ts := ""
		var night_on := city_night > 0.3
		for i in residential.windows.size():
			var on := night_on and rng.randf() < 0.35
			ls += "1" if on else "0"
			ts += "1" if on and rng.randf() < 0.15 else "0"
		var u := {}
		for h in residential.houses:
			for un in h.units:
				u[str(un.id)] = {"act": "tv" if night_on else "wach", "lit": ["wohnen", "kueche"] if night_on else []}
		residential.set_lights({"lit": ls, "tv": ts, "units": u, "minute": 0, "dark": night_on})
	await _vegshots(dir, RES_VIEWS, false)
	# Bewohner hinter dem Fenster (ohne Kern: je geladener Wohnung eine Person im Wohnzimmer)
	var h0: Dictionary = residential.houses[0]
	player.set_view(Vector3((float(h0.rect.minX) + float(h0.rect.maxX)) / 2.0, 1.7, float(h0.rect.minZ) - 7.0), PI, 0.0)
	for i in 20:
		await get_tree().process_frame
	if not CoreClient.online:
		var people: Array = []
		var wl: Array = Human.people_data().crowd.walkers
		var k := 0
		for id in residential.loaded:
			var h: Dictionary = residential.house_by_id[id]
			for rm in h.rooms:
				if rm.kind != "wohnen" or rm.unit == null:
					continue
				# Platz 1,6 m hinter einem Fenster des Wohnzimmers, Blick nach draußen
				for w in h.windows:
					if w.get("unit") != rm.unit or str(w.room) != "wohnen" or int(w.floor) != int(rm.floor):
						continue
					var px := float(w.x) - float(w.nx) * 1.6 - float(h.frame.cx)
					var pz := float(w.z) - float(w.nz) * 1.6 - float(h.frame.cz)
					var fu := float(w.nx) * float(h.frame.ax) + float(w.nz) * float(h.frame.az)
					var fv := float(w.nx) * float(h.frame.ix) + float(w.nz) * float(h.frame.iz)
					people.append({"id": str(rm.unit) + "-p0", "house": id, "unit": rm.unit, "kind": "erwachsen", "seed": k, "look": wl[k % wl.size()].look, "label": "telefoniert", "spot": {"key": "s", "room": rm.id, "floor": int(rm.floor), "u": px * float(h.frame.ax) + pz * float(h.frame.az), "v": px * float(h.frame.ix) + pz * float(h.frame.iz), "y": 0.0, "pose": "stehen", "fu": fu, "fv": fv, "action": "telefonieren"}})
					k += 1
					break
		residents.apply_state({"people": people, "entries": {}, "playgrounds": [], "dark": city_night > 0.3})
	for i in 40:
		await get_tree().process_frame
	if not residents.inside.is_empty():
		var rp: Residents.Inside = residents.inside.values()[0]
		for q: Residents.Inside in residents.inside.values():
			if int(q.floor) == 0:
				rp = q
		# Kamera vor einem Fenster des Raums, in dem die Person steht
		var tgt := rp.human.global_position + Vector3(0, 1.2, 0)
		var cam := tgt + Vector3(0, 0.4, -6.0)
		var best := INF
		for w in rp.h.windows:
			if w.get("unit") != Residents._unit_of(rp.id) or str(w.room) != "wohnen" or int(w.floor) != rp.floor:
				continue
			var wp := Vector3(float(w.x), float(w.y), float(w.z))
			var d := wp.distance_to(tgt)
			if d < best:
				best = d
				cam = wp + Vector3(float(w.nx), 0, float(w.nz)) * 3.2 + Vector3(0, 0.2, 0)
		var yp := _look({"pos": cam, "look": tgt})
		player.set_view(cam, yp.x, yp.y)
		for i in 30:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("bewohner_fenster.png"))
		print("VEGSHOT bewohner_fenster (%d Bewohner sichtbar, Raumleuchten %s)" % [residents.inside.size(), str(residents.lights.map(func(l: OmniLight3D) -> String: return "%.1f@%s" % [l.light_energy, str(l.position)]))])
	print("[Siedlung] %d Meshes, %d Dreiecke, %d Kollisionsformen, %d Innenräume geladen, %d Fenster beleuchtet, %d ms" % [residential.stats.meshes, residential.stats.triangles, residential.stats.colliders, residential.loaded.size(), residential.lit_windows(), residential.stats.build_ms])
	get_tree().quit(0)


## Wohnsiedlung (G9): Geometrie aus dem Hauptspiel, Licht, Innenräume, Kollision, Klingelschilder
func _restest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var r := residential
	_check(r.ok and r.houses.size() == 46 and r.stats.meshes > 20 and r.stats.triangles > 50000, "Siedlung geladen: %d Häuser, %d Meshes, %d Dreiecke (%d ms)" % [r.houses.size(), r.stats.meshes, r.stats.triangles, r.stats.build_ms], f)
	_check(r.stats.colliders == (r.geo.colliders as Array).size() and r.plates.size() == 46, "%d Kollisionsformen, %d Klingelschilder" % [r.stats.colliders, r.plates.size()], f)
	var veg := builder.vegetation
	var res_hedges: int = (r.geo.get("hedges", []) as Array).size()
	_check(res_hedges > 50 and veg.stats.hedges >= res_hedges, "Hecken, Büsche und Bäume der Siedlung aus der Vegetation (%d Hecken gesamt)" % veg.stats.hedges, f)
	# Haus mit Fernseher im Wohnzimmer
	var h0: Dictionary = r.houses[0]
	for h in r.houses:
		var has_tv := false
		for dv in (r.geo.interiors as Dictionary)[h.id].devices:
			if dv.kind == "tv":
				has_tv = true
		if has_tv and h.type == "efh":
			h0 = h
			break
	var lawn_in_house := veg.is_lawn((float(h0.rect.minX) + float(h0.rect.maxX)) / 2.0, (float(h0.rect.minZ) + float(h0.rect.maxZ)) / 2.0)
	_check(not lawn_in_house, "kein Gras im Haus (Rasenmaske)", f)
	# Kollision: Haus nicht begehbar
	var c := Vector3((float(h0.rect.minX) + float(h0.rect.maxX)) / 2.0, 0.0, (float(h0.rect.minZ) + float(h0.rect.maxZ)) / 2.0)
	var start := Vector3(c.x, 0.0, float(h0.rect.minZ) - 3.0) if float(h0.frame.iz) > 0.0 else Vector3(c.x, 0.0, float(h0.rect.maxZ) + 3.0)
	player.set_flying(false)
	player.place(start.x, start.z, 0.0)
	await _frames(3)
	var target := Vector3(c.x, 0.0, c.z)
	await _walk_to(target, 0.2, 4.0)
	var inside := player.global_position.x > float(h0.rect.minX) + 0.3 and player.global_position.x < float(h0.rect.maxX) - 0.3 and player.global_position.z > float(h0.rect.minZ) + 0.3 and player.global_position.z < float(h0.rect.maxZ) - 0.3
	_check(not inside, "Hauswand hält die Spielfigur auf", f)
	# Innenräume nach Entfernung
	player.place(c.x, float(h0.rect.minZ) - 6.0, 0.0)
	for i in 30:
		await get_tree().process_frame
	_check(r.loaded.has(str(h0.id)) and r.loaded.size() <= Residential.MAX_LOADED, "Innenraum des nahen Hauses geladen (%d geladen, max. %d)" % [r.loaded.size(), Residential.MAX_LOADED], f)
	var li: Dictionary = r.loaded.get(str(h0.id), {})
	_check(not li.is_empty() and (li.rooms as Array).size() >= 6, "Räume mit Möbeln (%d Teile)" % (li.get("rooms", []) as Array).size(), f)
	# Licht: Wohnzimmer mit Fernseher, Fenster leuchten, Innenraum im Fernsehlicht
	var unit_id := str(h0.units[0].id)
	var ls := ""
	var ts := ""
	var tv_win := -1
	for i in r.windows.size():
		var w: Dictionary = r.windows[i]
		var on: bool = w.get("unit") == unit_id and str(w.room) == "wohnen"
		ls += "1" if on else "0"
		ts += "1" if on else "0"
		if on and tv_win < 0:
			tv_win = i
	r.night = 0.9
	r.set_lights({"lit": ls, "tv": ts, "units": {unit_id: {"act": "tv", "lit": ["wohnen"]}}, "minute": 1, "dark": true})
	_check(r.lit_windows() > 0 and tv_win >= 0, "%d Fenster beleuchtet (Fernseher)" % r.lit_windows(), f)
	var tv_room := false
	var tv_screen := false
	for e in li.get("rooms", []):
		if (e[0] as MeshInstance3D).get_meta("mode", "") == "tv":
			tv_room = true
	for e in li.get("screens", []):
		if e[1] == "tv" and (e[0] as MeshInstance3D).get_meta("on", false):
			tv_screen = true
	_check(tv_room and tv_screen, "Wohnzimmer im Fernsehlicht, Fernseher läuft", f)
	_check(r._lamp_mat.emission_energy_multiplier > 1.0, "Vordachleuchten nachts an", f)
	# weit weg: Innenräume entladen
	player.place(40.0, -20.0, 0.0)
	for i in 10:
		await get_tree().process_frame
	_check(r.loaded.is_empty(), "außerhalb der Siedlung keine Innenräume geladen", f)
	# Klingelschild (Kern ersetzt)
	fake_core = func(fn: String, args: Array) -> Dictionary:
		if fn == "core.residentialDoor":
			if args[1] == "plate":
				return {"ok": true, "value": {"title": "Nordring 102", "subtitle": "Einfamilienhaus", "names": [{"label": "", "name": "Familie Test"}]}}
			return {"ok": true, "value": {"title": "Nordring 102", "text": "„Ja bitte?“"}}
		return {"ok": false, "value": null}
	var msgs: Array = []
	var cb := func(t: String, x: String) -> void: msgs.append([t, x])
	r.door_message.connect(cb)
	var plate: Node = r.plates[str(h0.id)]
	_check(plate.interact_prompt(player).begins_with("Klingelschild lesen"), "Haustür: Klingelschild lesen", f)
	await r.door_action(str(h0.id), "plate")
	_check(plate.interact_prompt(player).begins_with("Klingeln") and msgs.size() == 1 and "Familie Test" in str(msgs[0][1]), "Klingelschild zeigt die Namen, danach klingeln", f)
	await r.door_action(str(h0.id), "ring")
	_check(msgs.size() == 2 and "Ja bitte" in str(msgs[1][1]), "Klingeln: Antwort vom Kern", f)
	r.door_message.disconnect(cb)
	fake_core = Callable()
	print("RESTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bewohner (G9b): Figuren in den Wohnungen, Wege über Türen/Treppe, Kommen und Gehen, Spielplätze, Raumleuchten
func _residentstest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var r := residential
	var h0: Dictionary = r.houses[0]
	var unit: Dictionary = h0.units[0]
	var rooms := {}
	for rm in h0.rooms:
		rooms[str(rm.kind)] = rm
	var wohnen: Dictionary = rooms.get("wohnen", h0.rooms[0])
	var schlafen: Dictionary = rooms.get("schlafen", h0.rooms[0])
	var spot_sofa := {"key": "sofa", "room": wohnen.id, "floor": int(wohnen.floor), "u": (float(wohnen.box.u0) + float(wohnen.box.u1)) / 2.0, "v": (float(wohnen.box.v0) + float(wohnen.box.v1)) / 2.0, "y": 0.0, "pose": "sitzen", "seat": 0.46, "fu": 0.0, "fv": 1.0, "action": "handy"}
	var spot_bed := {"key": "bett", "room": schlafen.id, "floor": int(schlafen.floor), "u": (float(schlafen.box.u0) + float(schlafen.box.u1)) / 2.0, "v": (float(schlafen.box.v0) + float(schlafen.box.v1)) / 2.0, "y": 0.45, "pose": "liegen", "fu": 1.0, "fv": 0.0, "action": null}
	var look: Dictionary = Human.people_data().crowd.walkers[1].look
	var paths: Array = []
	fake_core = func(fn: String, args: Array) -> Dictionary:
		if fn == "core.residentPath":
			paths.append(args)
			var to: Dictionary = args[2]
			return {"ok": true, "value": [{"u": to.u, "v": to.v, "floor": int(schlafen.floor) if to.room == schlafen.id else int(wohnen.floor), "y": 0.0}]}
		return {"ok": false, "value": null}
	player.place((float(h0.rect.minX) + float(h0.rect.maxX)) / 2.0, float(h0.rect.minZ) - 6.0, 0.0)
	for i in 30:
		await get_tree().process_frame
	_check(r.loaded.has(str(h0.id)), "Innenraum geladen (Voraussetzung)", f)
	var person := {"id": str(unit.id) + "-p0", "house": h0.id, "unit": unit.id, "kind": "erwachsen", "name": "Test Person", "seed": 42, "look": look, "label": "sieht fern", "activity": "tv", "spot": spot_sofa}
	var pg_rect: Dictionary = r.data.playgrounds[0]
	var bench: Dictionary = r.data.benches[0]
	var state := {"minute": 900, "dark": false, "people": [person], "entries": {str(unit.id): {"room": wohnen.id, "u": float(h0.doorU), "v": float(h0.body.v0) + 0.6, "floor": 0}}, "playgrounds": [{"rect": pg_rect, "kids": [{"seed": 5, "look": look}, {"seed": 6, "look": look}], "parent": {"seed": 7, "look": look, "bench": bench}}]}
	residents.apply_state(state)
	var p: Residents.Inside = residents.inside.get(person.id)
	_check(p != null and p.human.current_clip.begins_with("Sitting"), "Bewohner sitzt auf dem Sofa (%s)" % (p.human.current_clip if p else "—"), f)
	_check(p != null and absf(p.human.global_position.y - Residents.floor_y(h0, int(wohnen.floor))) < 0.05, "auf der Fußbodenhöhe des Geschosses", f)
	# neuer Platz: Weg über den Kern, dann Liegen im Bett
	person.spot = spot_bed
	person.label = "schläft"
	residents.apply_state(state)
	await _frames(2)
	_check(paths.size() == 1 and paths[0][0] == h0.id, "Weg durch das Haus beim Kern angefragt", f)
	var arrived := await _wait_until(func() -> bool: return p.path.is_empty() and absf(p.human.rotation.x - PI / 2.0) < 0.01, 15.0)
	_check(arrived, "zum Bett gegangen und hingelegt", f)
	# Spielplatz: Kinder laufen, Elternteil sitzt auf der Bank
	player.place(float(pg_rect.minX) - 5.0, float(pg_rect.minZ) - 5.0, 0.0)
	await _frames(3)
	residents.apply_state(state)
	var kids := 0
	var parent_sits := false
	for id in residents.outside:
		var o: Residents.Outside = residents.outside[id]
		if o.sit:
			parent_sits = true
		elif not o.loop.is_empty():
			kids += 1
	_check(kids == 2 and parent_sits, "Spielplatz: %d Kinder, Elternteil auf der Bank" % kids, f)
	# Gehen: nicht mehr zu Hause → zur Tür, dann draußen zur Straße
	player.place((float(h0.rect.minX) + float(h0.rect.maxX)) / 2.0, float(h0.rect.minZ) - 6.0, 0.0)
	await _frames(3)
	person.spot = null
	person.label = "unterwegs"
	residents.apply_state(state)
	_check(p.leaving, "Bewohner geht aus dem Haus", f)
	var outside_now := await _wait_until(func() -> bool: return not residents.inside.has(person.id) and residents.outside.has(person.id), 20.0)
	_check(outside_now, "draußen auf dem Gartenweg zur Straße", f)
	# Raumleuchten nachts
	r.units[str(unit.id)] = {"act": "wach", "lit": ["schlafen", "wohnen"]}
	person.spot = spot_sofa
	residents.was_home[person.id] = true
	residents._remove_outside(person.id)
	state.dark = true
	residents.apply_state(state)
	await _frames(2)
	residents.apply_state(state)
	var lit_lights := 0
	for l in residents.lights:
		if l.light_energy > 0.0:
			lit_lights += 1
	_check(lit_lights >= 1, "nachts Raumleuchte über dem Bewohner (%d)" % lit_lights, f)
	fake_core = Callable()
	print("RESIDENTSTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Keller (G9c): Modell aus dem Hauptspiel, Zugang, Laufzeit-Teile nach Spielstand, Pakete, Versiegelung
const KELLER_FULL := {"owned": true, "closed": false, "closedUntil": 0, "alarm": false, "buyable": true, "price": 60000, "monitors": 6, "rig": 3, "security": 2, "bench": 3, "storage": 2, "capacity": 40,
	"stock": [{"id": "s1", "kind": "desktop", "stolen": false}, {"id": "s2", "kind": "laptop", "stolen": true}, {"id": "s3", "kind": "component", "stolen": false}, {"id": "s4", "kind": "phone", "stolen": false}, {"id": "s5", "kind": "laptop", "stolen": false}, {"id": "s6", "kind": "component", "stolen": true}, {"id": "s7", "kind": "desktop", "stolen": false}, {"id": "s8", "kind": "component", "stolen": false}, {"id": "s9", "kind": "component", "stolen": false}, {"id": "s10", "kind": "phone", "stolen": false}],
	"benchItem": {"id": "s2", "kind": "laptop", "display": false},
	"parcels": [{"id": "p1", "orderNumber": "SM-1041", "count": 2, "spot": 0, "items": ["RAM", "SSD"], "loc": null}, {"id": "p2", "orderNumber": "SM-1042", "count": 1, "spot": 1, "items": ["Laptop"], "loc": null}],
	"wallet": 12.5}


func _kellertest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var k := keller
	_check(k.ok and k.stats.meshes > 20 and k.stats.points == 8 and k.slots.size() >= 11 and k.parts.size() >= 28, "Keller aus dem Hauptspiel: %d Meshes, %d Lichter, %d Bedienpunkte, %d Einbauplätze, %d Vorlagen" % [k.stats.meshes, k.stats.lights, k.stats.points, k.slots.size(), k.parts.size()], f)
	var msgs: Array = []
	k.message.connect(func(t: String, x: String) -> void: msgs.append([t, x]))
	k.apply_state({"owned": false, "buyable": false})
	_check(k._door_prompt().begins_with("Abstellraum") and not k.shell.visible, "ohne Keller: Abstellraum verschlossen, Keller ausgeblendet", f)
	k._door_act()
	_check(msgs.size() == 1 and player.global_position.y > -1.0, "Tür bleibt zu", f)
	k.apply_state(KELLER_FULL)
	var count := func(slot: String) -> int: return (k.slots[slot] as Node3D).get_child_count()
	_check(count.call("monitors") == 7 and count.call("towers") == 3 and count.call("security") == 2 and count.call("bench_extras") == 1, "Ausbaustufen: 6 Monitore (+ Arm), 3 Rechner, 2 Sicherheitseinschübe, Lupenleuchte (%d/%d/%d/%d)" % [count.call("monitors"), count.call("towers"), count.call("security"), count.call("bench_extras")], f)
	_check(count.call("shelves") == 2 and count.call("stock") == 10 and count.call("bench_item") == 1 and k.parcels.size() == 2, "2 Regale, 10 Teile im Lager, Laptop auf der Arbeitsbank, 2 Pakete", f)
	var marks := 0
	for o in (k.slots.stock as Node3D).get_children():
		if o.find_child("stolen_mark", false, false) != null:
			marks += 1
	_check(marks == 2, "gestohlene Teile mit roter LED (%d)" % marks, f)
	_check(k._door_prompt() == "Kellertreppe hinuntergehen" and (k.slots.door_sign_open as Node3D).get_child_count() == 1, "mit Keller: Schild „Keller“, Treppe hinunter", f)
	# Hinunter, auf dem Kellerboden stehen, wieder hinauf
	player.set_flying(false)
	k._door_act()
	for i in 40:
		await get_tree().physics_frame
	var y := player.global_position.y
	_check(k.inside(player.global_position) and absf(y - Keller.KELLER_Y) < 0.3, "unten im Keller, steht auf dem Boden (y %.2f)" % y, f)
	k.go_up()
	for i in 10:
		await get_tree().physics_frame
	_check(player.global_position.y > -1.0 and not k.inside(player.global_position), "Treppe hinauf in den Flur", f)
	# Pakete auspacken (Kern ersetzt)
	var calls: Array = []
	fake_core = func(fn: String, args: Array) -> Dictionary:
		calls.append([fn, args])
		if fn == "core.keller":
			var s2: Dictionary = KELLER_FULL.duplicate(true)
			(s2.parcels as Array).remove_at(0)
			return {"ok": true, "value": s2}
		return {"ok": true, "value": null}
	(k.parcels["p1"] as InteractPoint).interact()
	await _frames(3)
	_check(calls.size() >= 2 and calls[0][0] == "underground/underground.unpackParcel" and calls[0][1][0] == "p1" and k.parcels.size() == 1, "Paket auspacken über den Kern, danach ein Paket weniger", f)
	# Razzia: versiegelt, während man unten ist → hinausbegleitet; Alarmleuchte
	k._door_act()
	for i in 5:
		await get_tree().physics_frame
	var sealed: Dictionary = KELLER_FULL.duplicate(true)
	sealed.closed = true
	sealed.alarm = true
	sealed.closedUntil = 9
	k.apply_state(sealed)
	for i in 10:
		await get_tree().process_frame
	_check(player.global_position.y > -1.0 and (k.slots.door_seal as Node3D).get_child_count() == 1, "versiegelt: hinausbegleitet, Siegel an der Tür", f)
	_check(k._beacon_mat.emission_energy_multiplier > 0.0, "Alarmleuchte an", f)
	fake_core = Callable()
	print("KELLERTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder des Kellers (voll ausgebaut)
func _kellershots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	keller.apply_state(KELLER_FULL)
	var y := Keller.KELLER_Y
	var views := [
		{"name": "keller_rechner", "pos": Vector3(46.0, y + 1.7, 25.6), "look": Vector3(51.5, y + 1.2, 25.6)},
		{"name": "keller_lager", "pos": Vector3(47.3, y + 1.7, 27.2), "look": Vector3(47.3, y + 0.9, 22.4)},
		{"name": "keller_werkbank", "pos": Vector3(47.0, y + 1.7, 25.0), "look": Vector3(47.6, y + 1.0, 29.5)},
		{"name": "keller_treppe", "pos": Vector3(50.5, y + 1.7, 24.0), "look": Vector3(43.0, y + 1.2, 28.0)},
		{"name": "kellertuer_flur", "pos": Vector3(3.5, 1.65, 8.25), "look": Vector3(0.2, 1.2, 8.25)},
	]
	await _vegshots(dir, views, true)


## Einbruch in Wohnungen (G9d): Planung, Schloss, begehbares Haus, Durchsuchen, Geräusche, Bewohner, Verlassen
func _homebreaktest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var bi := break_in
	var r := residential
	# Einfamilienhaus mit Obergeschoss, Fernseher und durchsuchbaren Möbeln
	var h0: Dictionary = r.houses[0]
	for h in r.houses:
		if h.type == "efh" and int(h.floors) >= 2 and not (h.stairs as Array).is_empty():
			h0 = h
			break
	var unit: Dictionary = h0.units[0]
	var calls: Array = []
	var run_state := {"house": h0.id, "unit": unit.id, "entry": "haustuer", "detected": false, "taken": []}
	fake_core = func(fn: String, args: Array) -> Dictionary:
		calls.append([fn, args])
		match fn:
			"core.homeRules":
				return {"ok": true, "value": {"noise": {"schritt": {"level": 0.08, "radius": 6}, "rennen": {"level": 0.32, "radius": 12}, "schloss": {"level": 0.45, "radius": 12}, "fenster": {"level": 0.4, "radius": 12}, "schublade": {"level": 0.25, "radius": 9}, "schrank": {"level": 0.3, "radius": 10}, "geraet": {"level": 0.3, "radius": 9}, "umstossen": {"level": 0.7, "radius": 16}, "aufheben": {"level": 0.12, "radius": 6}}, "awareDecay": 0.06}}
			"core.homePlan":
				return {"ok": true, "value": {"title": "%s %s" % [h0.street, int(h0.number)], "units": [{"id": unit.id, "label": unit.label, "name": unit.name}], "unit": {"id": unit.id, "label": unit.label, "name": unit.name, "persons": 2, "family": false, "alert": 0.5}, "blocked": null, "observation": "Alle Fenster der Wohnung sind dunkel.", "gear": {"gloves": true, "quietShoes": false, "lamp": true, "lampOn": false, "freeKg": 8.5}, "notes": [], "options": [{"id": "haustuer", "label": "Haustür", "where": "vorn an der Haustür", "tool": "dietrich", "toolName": "Dietrich-Set", "hasTool": true, "chance": 0.55, "noise": 0.45, "available": true, "reason": null, "here": true, "pins": 5}]}}
			"residential/burglary.homeBreakIn":
				CoreClient.state.homes = {"run": run_state, "stats": {"arrests": 0}, "emptied": {}}
				return {"ok": true, "value": {"ok": true, "text": "Die Tür ist offen."}}
			"residential/burglary.homeSearch":
				return {"ok": true, "value": {"ok": true, "text": "Gefunden: 20 €", "found": [{"def": "bargeld", "qty": 20}], "noise": "schublade"}}
			"residential/burglary.homeTakeDevice":
				return {"ok": true, "value": {"ok": true, "text": "Laptop eingepackt.", "found": [{"def": "laptop", "qty": 1}], "noise": "aufheben"}}
			"residential/burglary.homeDetected":
				run_state.detected = true
				return {"ok": true, "value": {"ok": true, "text": "Polizei gerufen"}}
			"residential/burglary.homeLeave":
				CoreClient.state.homes = {"run": null, "stats": {"arrests": 0}, "emptied": {}}
				return {"ok": true, "value": {"ok": true, "text": "Weg"}}
		return {"ok": true, "value": null}
	var rr: Dictionary = await core_call("core.homeRules", [])
	bi.rules = rr.value
	CoreClient.state.homes = {"run": null, "stats": {"arrests": 0}, "emptied": {}}
	# Zugänge nur nachts planbar, dann statt Klingelschild
	bi.set_gate(true, [unit.id])
	var doors := bi.plan_points.filter(func(ip: InteractPoint) -> bool: return ip.visible and ip.get_meta("kind") == "door")
	_check(doors.size() == r.houses.size() * 2 and not (r.plates[str(h0.id)] as Node3D).visible, "nachts: %d Türen zum Planen, Klingelschilder aus" % doors.size(), f)
	bi.set_gate(false, [])
	_check(bi.plan_points.all(func(ip: InteractPoint) -> bool: return not ip.visible) and (r.plates[str(h0.id)] as Node3D).visible, "tagsüber: nur Klingelschilder", f)
	# Planung öffnen
	var p0 := HomeBreakIn.lx(h0, float(h0.doorU), float(h0.body.v0) - 2.0)
	player.set_flying(false)
	player.place(p0.x, p0.y, 0.0)
	await bi.open_plan(str(h0.id), "vorn", "")
	_check(bi.panel.visible and bi.panel.buttons.size() >= 2, "Planungsfenster mit Zugängen und „Schloss knacken“", f)
	# Schloss knacken: Minispiel mit 5 Stiften, Treffer im grünen Bereich
	bi.panel.close()
	bi.start_pick(str(h0.id), str(unit.id), {"id": "haustuer", "pins": 5})
	_check(bi.lock_ui.visible and player.frozen and int(bi.minigame.pins) == 5, "Schloss-Minispiel (5 Stifte), Figur steht still", f)
	for k in 5:
		bi.minigame.pos = bi.minigame.zone
		bi.pick_press()
	await _frames(3)
	_check(not bi.lock_ui.visible and not player.frozen and not bi.active.is_empty(), "alle Stifte gesetzt → Einbruch beginnt", f)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "residential/burglary.homeBreakIn" and float(c[1][2]) > 0.9), "Ergebnis des Minispiels an den Kern (Qualität)", f)
	# Begehbar: durch die Haustür hinein, Treppe hinauf ins Obergeschoss
	var inside := HomeBreakIn.lx(h0, float(h0.doorU), float(h0.body.v0) + 1.2)
	# vor der Stufe starten (Mülltonnen stehen neben dem Weg zur Tür)
	var step := HomeBreakIn.lx(h0, float(h0.doorU), float(h0.body.v0) - 0.9)
	player.place(step.x, step.y, 0.0, 0.2)
	await _frames(3)
	await _walk_to(Vector3(inside.x, 0, inside.y), 0.3, 6.0)
	var lp := HomeBreakIn.local_of(h0, player.global_position.x, player.global_position.z)
	_check(HomeBreakIn.in_box(h0.body, lp.x, lp.y) and player.global_position.y > float(h0.plinth) - 0.05, "durch die Haustür ins Haus (Sockelhöhe %.2f m)" % player.global_position.y, f)
	var st: Dictionary = h0.stairs[0]
	var sb: Dictionary = st.box
	var bottom := HomeBreakIn.lx(h0, (float(sb.u0) + float(sb.u1)) / 2.0, float(sb.v0) - 0.3)
	var top := HomeBreakIn.lx(h0, (float(sb.u0) + float(sb.u1)) / 2.0, float(sb.v1) + 0.6)
	player.place(bottom.x, bottom.y, 0.0, Residents.floor_y(h0, int(st.floor)) + 0.05)
	await _frames(3)
	await _walk_to(Vector3(top.x, 0, top.y), 0.4, 8.0)
	_check(player.global_position.y > Residents.floor_y(h0, int(st.floor) + 1) - 0.3, "Treppe hinauf ins Obergeschoss (y %.2f)" % player.global_position.y, f)
	# Wände halten auf: im Erdgeschoss gegen eine Außenwand laufen
	var mid := HomeBreakIn.lx(h0, (float(h0.body.u0) + float(h0.body.u1)) / 2.0, (float(h0.body.v0) + float(h0.body.v1)) / 2.0)
	player.place(mid.x, mid.y, 0.0, Residents.floor_y(h0, 0) + 0.05)
	var outward := HomeBreakIn.lx(h0, float(h0.body.u0) - 3.0, (float(h0.body.v0) + float(h0.body.v1)) / 2.0)
	await _walk_to(Vector3(outward.x, 0, outward.y), 0.3, 4.0)
	var lp2 := HomeBreakIn.local_of(h0, player.global_position.x, player.global_position.z)
	_check(lp2.x > float(h0.body.u0), "Außenwand hält auf (kein Weg durch die Wand)", f)
	# Durchsuchen: Fortschritt, Geräusch, Ergebnis vom Kern
	var search_ip: InteractPoint = null
	var device_ip: InteractPoint = null
	for ip in bi.run_points:
		var pr := ip.interact_prompt(player)
		if pr.ends_with("durchsuchen") and search_ip == null:
			search_ip = ip
		if pr.ends_with("einpacken") and device_ip == null:
			device_ip = ip
	_check(search_ip != null, "durchsuchbare Möbel in der Wohnung (%d Bedienpunkte)" % bi.run_points.size(), f)
	if search_ip:
		player.place(search_ip.global_position.x, search_ip.global_position.z, 0.0, search_ip.global_position.y - 0.5)
		await _frames(2)
		bi.noise_max = 0.0
		search_ip.interact()
		var done := await _wait_until(func() -> bool: return bi.searching.is_empty(), 8.0)
		await _frames(3)
		_check(done and bi.noise_max > 0.1 and calls.any(func(c: Array) -> bool: return c[0] == "residential/burglary.homeSearch"), "durchsucht (Lärm %.2f), Fund vom Kern" % bi.noise_max, f)
	if device_ip:
		player.place(device_ip.global_position.x, device_ip.global_position.z, 0.0, device_ip.global_position.y - 0.5)
		await _frames(2)
		device_ip.interact()
		await _wait_until(func() -> bool: return bi.searching.is_empty(), 8.0)
		await _frames(3)
		_check(not r.taken.is_empty(), "Gerät eingepackt – fehlt im Innenraum", f)
	# Geräusche wecken: ein schlafender Bewohner im Nachbarraum (Figur in der Hausmitte im Erdgeschoss)
	player.place(mid.x, mid.y, 0.0, Residents.floor_y(h0, 0) + 0.05)
	await _frames(2)
	lp2 = HomeBreakIn.local_of(h0, player.global_position.x, player.global_position.z)
	var rid := str(unit.id) + "-p0"
	bi.aware[rid] = {"name": "Test Bewohner", "level": 0.0, "state": "schlaeft", "see": 0.0, "timer": 0.0, "target": null}
	residents.where_override[rid] = {"room": h0.rooms[0].id, "u": lp2.x + 1.5, "v": lp2.y, "floor": 0}
	bi.crouch = false
	for k in 8:
		bi.emit("umstossen")
	bi._update_aware(0.1, h0)
	_check(bi.aware[rid].state == "aufgewacht", "laute Geräusche wecken Schlafende (Unruhe %.2f)" % float(bi.aware[rid].level), f)
	# Gesehen werden: wach, gleicher Raum, nah → Polizei
	bi.aware[rid].state = "wach"
	var proom := bi._room_at(h0, 0, lp2)
	residents.where_override[rid] = {"room": proom.get("id", h0.rooms[0].id), "u": lp2.x + 0.8, "v": lp2.y, "floor": 0}
	for k in 20:
		bi._update_aware(0.1, h0)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "residential/burglary.homeDetected"), "entdeckt → Polizei gerufen", f)
	residents.where_override.clear()
	# Ducken: halbe Geschwindigkeit, tiefer Blick
	bi.set_crouch(true)
	_check(player.speed_factor < 0.6 and player.eye_offset < 0.0, "C duckt (langsamer, tiefer)", f)
	bi.set_crouch(false)
	# Hinaus durch die Haustür beendet den Einbruch
	player.place(p0.x, p0.y, 0.0)
	for i in 10:
		await get_tree().process_frame
	_check(bi.active.is_empty() and calls.any(func(c: Array) -> bool: return c[0] == "residential/burglary.homeLeave") and not bi.hud.visible, "hinaus → Einbruch beendet, Hauskollision wieder geschlossen", f)
	fake_core = Callable()
	print("HOMEBREAKTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder Einbruch (G9d): Planung, Schloss, im Haus (nachts)
func _homebreakshots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	var r := residential
	var h0: Dictionary = r.houses[0]
	for h in r.houses:
		if h.type == "efh" and int(h.floors) >= 2:
			h0 = h
			break
	var unit: Dictionary = h0.units[0]
	fake_core = func(fn: String, _args: Array) -> Dictionary:
		match fn:
			"core.homePlan":
				return {"ok": true, "value": {"title": "%s %s" % [h0.street, int(h0.number)], "units": [{"id": unit.id, "label": unit.label, "name": unit.name}], "unit": {"id": unit.id, "label": unit.label, "name": unit.name, "persons": 3, "family": true, "alert": 0.4}, "blocked": null, "observation": "Licht: Wohnzimmer – der Fernseher flackert.", "gear": {"gloves": true, "quietShoes": true, "lamp": true, "lampOn": false, "freeKg": 7.5}, "notes": ["Tag 3, 23:10: Haus: Alle Fenster der Wohnung sind dunkel."], "options": [
					{"id": "haustuer", "label": "Haustür", "where": "vorn an der Haustür", "toolName": "Dietrich-Set", "chance": 0.55, "noise": 0.45, "available": true, "reason": null, "here": true, "pins": 5},
					{"id": "hintertuer", "label": "Terrassentür", "where": "hinten im Garten", "toolName": "Dietrich-Set", "chance": 0.68, "noise": 0.3, "available": true, "reason": null, "here": false, "pins": 4},
					{"id": "fenster", "label": "Gekipptes Fenster", "where": "Erdgeschoss", "toolName": "Glasschneider", "chance": 0.85, "noise": 0.2, "available": false, "reason": "Heute Nacht ist kein Fenster gekippt.", "here": false, "pins": 3}]}}
			"residential/burglary.homeBreakIn":
				CoreClient.state.homes = {"run": {"house": h0.id, "unit": unit.id, "entry": "haustuer", "detected": false}, "stats": {"arrests": 0}, "emptied": {}}
				return {"ok": true, "value": {"ok": true, "text": "Das Schloss gibt nach – du bist drin."}}
		return {"ok": true, "value": null}
	var p0 := HomeBreakIn.lx(h0, float(h0.doorU), float(h0.body.v0) - 2.2)
	player.set_flying(false)
	player.place(p0.x, p0.y, atan2(-float(h0.frame.ix), -float(h0.frame.iz)))
	for i in 30:
		await get_tree().process_frame
	await break_in.open_plan(str(h0.id), "vorn", "")
	for i in 10:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(dir.path_join("einbruch_planen.png"))
	print("VEGSHOT einbruch_planen")
	break_in.panel.close()
	break_in.start_pick(str(h0.id), str(unit.id), {"id": "haustuer", "pins": 5})
	break_in.minigame.set = 2
	break_in._render_pins()
	for i in 20:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(dir.path_join("einbruch_schloss.png"))
	print("VEGSHOT einbruch_schloss")
	break_in.end_pick(true, 1.0)
	await _frames(5)
	# im Haus: Wohnzimmer (Erdgeschoss), Blick in den Raum
	var wohnen: Dictionary = h0.rooms[0]
	for rm in h0.rooms:
		if rm.kind == "wohnen" and int(rm.floor) == 0:
			wohnen = rm
	var bx: Dictionary = wohnen.box
	var c0 := HomeBreakIn.lx(h0, float(bx.u0) + 0.6, float(bx.v0) + 0.6)
	var c1 := HomeBreakIn.lx(h0, float(bx.u1) - 0.5, float(bx.v1) - 0.5)
	var yaw := atan2(-(c1.x - c0.x), -(c1.y - c0.y))
	player.place(c0.x, c0.y, yaw, Residents.floor_y(h0, 0) + 0.05)
	player.view_pitch = -0.15
	break_in.noise_now = 0.3
	for i in 40:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(dir.path_join("einbruch_im_haus.png"))
	print("VEGSHOT einbruch_im_haus")
	fake_core = Callable()
	get_tree().quit(0)


## Nachteinbrüche (G9e): Fronten, Planung, Innenraum, Beute, Alarmanlage, Kameras, Wache, Verlassen
func _night_state(cust: String, with_run: bool) -> Dictionary:
	var tpl := str((night_ops.data.sites as Dictionary)[cust].template)
	var b := {"id": cust, "name": "Testkunde", "kind": tpl, "security": 3, "baseSecurity": 3, "cameras": 2, "alertUntil": 0, "breakIns": 0,
		"equipment": [{"id": "d1", "name": "Business-Laptop", "lootType": "buero-laptop", "spot": 0, "taken": false, "weight": 2.1, "size": 1},
			{"id": "d2", "name": "Server", "lootType": "server", "spot": (night_ops.data.layouts[tpl].spots as Array).size() - 1, "taken": false, "weight": 18, "size": 3},
			{"id": "d3", "name": "Monitor", "lootType": "monitor", "spot": 1, "taken": false, "weight": 4, "size": 2}],
		"windows": ["zu", "gekippt"], "door": "abgeschlossen", "alarm": "scharf", "alarmCode": "1234",
		"guard": {"company": "Wachdienst", "name": "Herr Wache", "shiftStart": 1200, "shiftEnd": 360, "onDuty": true, "vigilance": 1.0},
		"intel": {"equipment": true, "layout": true, "cameras": true, "guard": true, "alarmCode": false, "observed": null, "notes": []}}
	var run: Variant = null
	if with_run:
		run = {"buildingId": cust, "missionId": null, "started": 100, "entry": "tuer", "alarm": "scharf", "policeAt": null, "alarmDeadline": 1385, "lastEventMinute": 0, "detections": 0, "seenByGuard": false, "filmed": false, "bag": [], "noise": 0.0}
	return {"buildings": {cust: b}, "run": run, "wanted": {"arrests": 0, "level": 0.0}, "missions": [], "business": {"tier": 1}}


func _nighttest() -> void:
	var f: Array[String] = []
	for i in 5:
		await get_tree().process_frame
	var no := night_ops
	_check(no.ok and no.fronts.size() == builder.city.plots.size() and no.sites_root != null and no.sites_root.get_child_count() == 4, "Kundengebäude: %d Fronten, 4 Innenräume aus dem Hauptspiel" % no.fronts.size(), f)
	var cust := str(builder.city.plots[0].customerId)
	var tpl := str((no.data.sites as Dictionary)[cust].template)
	var L: Dictionary = no.data.layouts[tpl]
	var org: Dictionary = no.data.origins[tpl]
	var calls: Array = []
	CoreClient.state = {"time": {"day": 2, "minute": 1380}, "night": _night_state(cust, false)}
	fake_core = func(fn: String, args: Array) -> Dictionary:
		calls.append([fn, args])
		match fn:
			"core.nightPlan":
				return {"ok": true, "value": {"title": "Testkunde", "subtitle": "Nacht · 23:00", "night": true, "rows": [{"label": "Tür", "value": "abgeschlossen", "status": "muted"}], "mission": null, "notes": [], "blocked": null, "options": [{"method": "tuer", "label": "Türschloss knacken", "chance": 0.6, "noise": 0.4, "minutes": 2, "blocked": null}]}}
			"night/night.breakIn":
				(CoreClient.state.night as Dictionary).run = _night_state(cust, true).run
				return {"ok": true, "value": {"ok": true, "text": "Drin."}}
			"core.nightBag":
				return {"ok": true, "value": {"slots": 0, "weight": 0, "capSlots": 8, "capWeight": 25, "value": 0, "speed": 0.9, "stars": ""}}
			"night/night.takeLoot":
				return {"ok": true, "value": {"ok": true, "text": "Eingepackt."}}
			"night/night.disarmAlarm":
				return {"ok": true, "value": {"ok": true, "text": "Anlage aus."}}
			"night/night.reportDetection":
				return {"ok": true, "value": {"ok": true, "text": "Gesehen!"}}
			"night/night.leaveBuilding":
				(CoreClient.state.night as Dictionary).run = null
				return {"ok": true, "value": {"ok": true, "text": "Draußen."}}
		return {"ok": true, "value": null}
	# Planung an der Gebäudefront
	await no.open_plan(cust)
	_check(break_in.panel.visible and break_in.panel.buttons.size() >= 1, "Planungsfenster mit Einstiegswegen", f)
	break_in.panel.close()
	player.set_flying(false)
	await no.break_in(cust, {"method": "tuer"})
	await _frames(5)
	var lp := player.global_position - Vector3(float(org.x), 0, float(org.z))
	_check(lp.x > 0 and lp.x < float(L.w) and lp.z > 0 and lp.z < float(L.d), "Einbruch: Spielfigur im Innenraum (%.1f, %.1f)" % [lp.x, lp.z], f)
	_check(no.loot.size() == 3 and no.cams.size() == 2 and no.cams[0].cone != null and not no.guard.is_empty() and no.panel_ip != null, "Beute (3), Kameras mit Sichtfeld (2), Wache, Bedienteil", f)
	_check(no.hud.visible, "Einbruch-Anzeige sichtbar", f)
	# Beute einpacken, Alarmanlage
	(no.loot["d1"] as InteractPoint).interact()
	no.panel_ip.interact()
	await _frames(3)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "night/night.takeLoot" and c[1][0] == "d1") and calls.any(func(c: Array) -> bool: return c[0] == "night/night.disarmAlarm"), "einpacken und Alarmanlage über den Kern", f)
	# Kamera: im Sichtkegel → Verdacht steigt → Meldung
	var cam0: Dictionary = L.cameras[0]
	var cdir := no.camera_dir(cam0, no.elapsed, 0)
	var at := Vector2(float(cam0.x), float(cam0.z)) + Vector2(cos(deg_to_rad(cdir)), sin(deg_to_rad(cdir))) * 3.0
	no.guard.sim.x = 50.0
	no.guard.sim.z = 50.0
	var hit := false
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < 5000 and not hit:
		cdir = no.camera_dir(cam0, no.elapsed, 0)
		at = Vector2(float(cam0.x), float(cam0.z)) + Vector2(cos(deg_to_rad(cdir)), sin(deg_to_rad(cdir))) * 3.0
		player.place(float(org.x) + at.x, float(org.z) + at.y, 0.0)
		await get_tree().process_frame
		hit = calls.any(func(c: Array) -> bool: return c[0] == "night/night.reportDetection" and c[1][0] == "kamera")
	_check(hit, "Kamera erkennt die Spielfigur im Sichtkegel → Meldung an das Nachtsystem", f)
	# Wache (Regeln wie stepGuard): sieht die Figur vor sich → Verfolgung → gestellt
	var g := GuardSim.create(L, 0)
	g.dir = 0.0
	var spotted := false
	var caught := false
	var px := g.x + 3.0
	var pz := g.z
	for i in 300:
		var r := g.step(L, 0.05, {"x": px, "z": pz, "crouch": false, "noise": 0.0}, 1.0, "dienst", no.data.detection, no.data.guardSpeed)
		spotted = spotted or r.spotted
		if r.caught:
			caught = true
			break
	_check(spotted and caught, "Wache: sieht die Figur, verfolgt und stellt sie", f)
	var g2 := GuardSim.create(L, 0)
	var start := Vector2(g2.x, g2.z)
	for i in 200:
		g2.step(L, 0.05, {}, 1.0, "dienst", no.data.detection, no.data.guardSpeed)
	_check(Vector2(g2.x, g2.z).distance_to(start) > 1.0 and g2.mode == "patrouille", "Wache läuft ihre Runde", f)
	# Ducken
	no.set_crouch(true)
	await _frames(2)
	_check(player.eye_offset < 0.0 and player.speed_factor < 0.5, "C duckt (Last und Ducken bremsen: %.2f)" % player.speed_factor, f)
	no.set_crouch(false)
	# Hinaus durch die Eingangstür
	player.place(float(org.x) + float(L.door), float(org.z) - 3.0, 0.0)
	await _frames(5)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "night/night.leaveBuilding") and no.shown_run == "", "hinaus → Gebäude verlassen, Innenraum aufgeräumt", f)
	fake_core = Callable()
	print("NIGHTTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder Nachteinbruch (G9e): Innenraum mit Wache, Kameras und Beute
func _nightshots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	var cust := str(builder.city.plots[0].customerId)
	var tpl := str((night_ops.data.sites as Dictionary)[cust].template)
	var L: Dictionary = night_ops.data.layouts[tpl]
	var org: Dictionary = night_ops.data.origins[tpl]
	CoreClient.state = {"time": {"day": 2, "minute": 1380}, "night": _night_state(cust, true)}
	fake_core = func(_fn: String, _a: Array) -> Dictionary: return {"ok": true, "value": {"slots": 1, "weight": 2.1, "capSlots": 8, "capWeight": 25, "value": 650, "speed": 0.9, "stars": "★"}}
	player.set_flying(false)
	player.place(float(org.x) + float(L.door), float(org.z) + 1.4, PI)
	for i in 60:
		await get_tree().process_frame
	night_ops.guard.sim.x = float(L.w) * 0.6
	night_ops.guard.sim.z = float(L.d) * 0.5
	var views := [
		{"name": "nacht_innenraum", "pos": Vector3(float(org.x) + 1.0, 1.7, float(org.z) + 1.0), "look": Vector3(float(org.x) + float(L.w) * 0.6, 0.9, float(org.z) + float(L.d) * 0.6)},
		{"name": "nacht_kamera", "pos": Vector3(float(org.x) + 3.5, 2.2, float(org.z) + 3.5), "look": Vector3(float(org.x) + 0.4, 1.0, float(org.z) + 0.4)},
	]
	for v in views:
		var yp := _look(v)
		player.set_view(v.pos, yp.x, yp.y)
		for i in 40:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("%s.png" % v.name))
		print("VEGSHOT %s" % v.name)
	fake_core = Callable()
	get_tree().quit(0)


## G10 · Audio: Klänge berechnet, Kern-Ereignisse, Meldungston, Schritte, Türen, Raumklang, Wohnungsgeräusche, Tippen, Stufenaufstieg
func _audiotest() -> void:
	var f: Array[String] = []
	if not Sfx.is_ready:
		await Sfx.rendered
	var missing := Sfx.SOUNDS.filter(func(n: String) -> bool: return not Sfx.streams.has(n))
	var bad := []
	for n: String in Sfx.SOUNDS:
		for w: AudioStreamWAV in Sfx.streams.get(n, []):
			var pk := Sfx.peak_of(w)
			if pk < 0.01 or pk >= 1.0:
				bad.append("%s %.3f" % [n, pk])
	_check(missing.is_empty() and bad.is_empty(), "%d Klänge berechnet in %d ms, alle hörbar und ohne Übersteuerung %s" % [Sfx.SOUNDS.size(), Sfx.render_ms, bad], f)
	var bell: AudioStreamWAV = Sfx.streams.doorbell[0]
	_check(absf(bell.get_length() - 1.28) < 0.05 and (Sfx.streams.step as Array).size() == 6 and (Sfx.streams.step[0] as AudioStreamWAV).data != (Sfx.streams.step[1] as AudioStreamWAV).data, "Klingel %.2f s (wie Hauptspiel 1,25 s), Schritte in 6 Varianten" % bell.get_length(), f)
	var seam := true
	for k in Sfx.loops:
		var w: AudioStreamWAV = Sfx.loops[k]
		var a := w.data.decode_s16(0) / 32767.0
		var b := w.data.decode_s16(w.data.size() - 2) / 32767.0
		seam = seam and w.loop_mode == AudioStreamWAV.LOOP_FORWARD and absf(a - b) < 0.08
	_check(seam and Sfx.loops.size() == 4, "Raumklang-Schleifen nahtlos (Brummen, Lüftung, Fernseher, Musik)", f)
	# Kern-Ereignisse und Meldungston
	Sfx.played.clear()
	_on_core_event("sound", {"name": "cash", "volume": 0.5})
	_on_core_event("sound", {"name": "cash", "volume": 0.5})
	_on_core_event("notify", {"kind": "success", "text": "Test"})
	_on_core_event("notify", {"kind": "warning", "text": "Test"})
	_check(Sfx.played == [["cash", 0.5], ["success", 0.8], ["notify", 0.8]], "Kern-Geräusch (doppelt in 60 ms nur einmal), Meldungston je Art: %s" % [Sfx.played], f)
	# Schritte beim Gehen (0,68 m Schrittlänge)
	Sfx.played.clear()
	player.set_flying(false)
	player.place(3.0, 8.25, -PI / 2.0)
	await _frames(10)
	var p0 := player.global_position
	var p1 := await _walk(-PI / 2.0, 1.5)
	var steps := Sfx.played.filter(func(e: Array) -> bool: return e[0] == "step").size()
	var walked := Vector2(p1.x - p0.x, p1.z - p0.z).length()
	_check(steps >= int(walked / 0.68) - 1 and steps >= 2, "Schritte: %d auf %.1f m" % [steps, walked], f)
	player.use_override = false
	# Tür
	Sfx.played.clear()
	var door: Door = null
	for d in builder.doors:
		if d.kind == "hinged" and not d.locked:
			door = d
			break
	if door:
		door.toggle(player.global_position)
		door.toggle(player.global_position)
	_check(door != null and Sfx.played.filter(func(e: Array) -> bool: return e[0] == "door").size() == 1, "Tür öffnen knarrt (zweites Mal innerhalb 60 ms unterdrückt)", f)
	# Raumklang: Serverraum laut, weit weg nur Lüftung
	player.place(20.5, 3.5, 0.0)
	await _wait_until(func() -> bool: return float(Sfx.gains.hum) > 0.095, 3.0)
	_check(float(Sfx.gains.hum) > 0.095 and float(Sfx.gains.air) > 0.06, "im Serverraum: Brummen %.3f, Lüftung %.3f" % [Sfx.gains.hum, Sfx.gains.air], f)
	player.place(3.0, 12.0, 0.0)
	await _wait_until(func() -> bool: return float(Sfx.gains.hum) < 0.005, 4.0)
	_check(float(Sfx.gains.hum) < 0.005 and absf(float(Sfx.gains.air) - 0.018) < 0.004, "im Hauptbüro: kein Brummen, leise Lüftung %.3f" % Sfx.gains.air, f)
	# Raumklang ausschalten
	_apply_settings_local({"ambience": false})
	await _wait_until(func() -> bool: return Sfx._amb_fade < 0.01, 2.0)
	var amb_off := Sfx._amb_fade < 0.01
	_apply_settings_local({"ambience": true})
	_check(amb_off, "Einstellung „Raumklang“ blendet die Geräuschkulisse aus", f)
	# Tippen im Hauptbüro, wenn Mitarbeiter da sind
	Sfx.played.clear()
	CoreClient.state = {"company": {"level": 3, "employees": [{"id": "e1"}, {"id": "e2"}, {"id": "e3", "training": true}]}}
	await _wait_until(func() -> bool: return Sfx.played.any(func(e: Array) -> bool: return e[0] == "typing"), 3.0)
	var typing: Array = Sfx.played.filter(func(e: Array) -> bool: return e[0] == "typing")
	_check(not typing.is_empty() and is_equal_approx(float(typing[0][1]), 0.2), "Mitarbeiter tippen im Hauptbüro (2 arbeiten → Lautstärke 0,20)", f)
	# Stufenaufstieg
	_last_level = -1
	_on_state_changed(["company"])
	Sfx.played.clear()
	(CoreClient.state.company as Dictionary).level = 4
	_on_state_changed(["company"])
	_check(Sfx.played.any(func(e: Array) -> bool: return e[0] == "levelup") and Sfx.played.any(func(e: Array) -> bool: return e[0] == "success"), "Stufenaufstieg: Fanfare und Meldung", f)
	CoreClient.state = {}
	# Wohnsiedlung: Fernseher und Musik aus geladenen Wohnungen
	var h: Dictionary = {}
	for hh in residential.houses:
		if (hh.units as Array).size() >= 1 and hh.type == "efh":
			h = hh
			break
	residential.load_interior(str(h.id))
	var r: Dictionary = h.rect
	var c := Vector3((float(r.minX) + float(r.maxX)) / 2.0, 0.1, (float(r.minZ) + float(r.maxZ)) / 2.0)
	residential.units = {str(h.units[0].id): {"act": "tv", "lit": [], "music": true}}
	var lv := residential.sound_levels(c)
	var far := residential.sound_levels(c + Vector3(30, 0, 0))
	residential.units = {str(h.units[0].id): {"act": "schlaeft", "lit": []}}
	var quiet := residential.sound_levels(c)
	_check(float(lv.tv) > 0.9 and float(lv.music) > 0.9 and float(far.tv) < 0.05 and float(quiet.tv) == 0.0 and float(quiet.music) == 0.0, "Wohnung: Fernseher/Musik im Haus %.2f/%.2f, 30 m daneben %.3f, Schlafende still" % [lv.tv, lv.music, far.tv], f)
	residential.units = {str(h.units[0].id): {"act": "tv", "lit": [], "music": true}}
	player.place(c.x, c.z, 0.0, 0.1)
	await _wait_until(func() -> bool: return float(Sfx.gains.tv) > 0.05, 3.0)
	_check((Sfx._amb_players.tv as AudioStreamPlayer).playing and (Sfx._amb_players.music as AudioStreamPlayer).playing and float(Sfx.gains.tv) > 0.05, "im Haus: Fernseher- und Musikschleife laufen (Pegel %.3f/%.3f)" % [Sfx.gains.tv, Sfx.gains.music], f)
	print("AUDIOTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## G4b · Anbau-Ausstattung: Räume nach Anmietung, Mietschilder, Lounge, Stellplätze, Kisten tragen und aufstellen
func _annextest() -> void:
	var f: Array[String] = []
	await _frames(5)
	var ax := annex
	_check(ax != null and ax.ok and ax.rooms.size() == 6 and ax.slots.size() == 18 and ax.lounge != null and ax.station != null, "Anbau aus dem Hauptspiel: %d Räume, %d Stellplätze, Lounge, Montageplatz 2 (%d Meshes)" % [ax.rooms.size() if ax else 0, ax.slots.size() if ax else 0, ax.stats.meshes if ax else 0], f)
	# Nichts angemietet: Räume leer und dunkel, Mietschilder sichtbar, keine Lounge
	var st := {"expansion": {"rooms": [], "furniture": [], "seq": 0}, "items": {}}
	CoreClient.state = st
	_on_state_changed(["expansion", "items"])
	var any_room := ax.rooms.values().any(func(n: Node3D) -> bool: return n.visible)
	_check(not any_room and not ax.lounge.visible and (ax.rent.annex[0] as Node3D).visible and (ax.rent["server-ext"][0] as Node3D).visible and not (ax.rent.meeting[0] as Node3D).visible, "ohne Anmietung: Räume leer, Schild „Erweiterungsfläche“ und „Frei“ an Serverraum 2", f)
	# Anbau + Lager + Lounge angemietet
	st.expansion.rooms = ["annex", "storage", "lounge"]
	_on_state_changed(["expansion"])
	var lit := (ax.lights.storage as Array).all(func(o: OmniLight3D) -> bool: return o.visible)
	_check((ax.rooms.storage as Node3D).visible and lit and not (ax.rooms.meeting as Node3D).visible and not (ax.rent.annex[0] as Node3D).visible and not (ax.rent.storage[0] as Node3D).visible and (ax.rent.meeting[0] as Node3D).visible, "Lager angemietet: eingerichtet und beleuchtet; Mietschild weg, Besprechungsraum weiter „Frei“", f)
	_check(ax.lounge.visible and ax.lounge_shapes.all(func(c: CollisionShape3D) -> bool: return not c.disabled), "Empfangslounge sichtbar und mit Kollision", f)
	var s0: Dictionary = ax.slots["storage:0"]
	_check((s0.ip as InteractPoint).is_in_group("interactable") and (s0.marker as Node3D).visible and (s0.ip as InteractPoint).visible and (s0.shape as CollisionShape3D).disabled and not (s0.fur as Node3D).visible, "Stellplatz frei: Markierung und Bedienpunkt, keine Kollision", f)
	# Kiste geliefert → im Anbauflur an ihrem Lieferplatz
	st.expansion.furniture = [{"id": "fur-1", "type": "storage-rack", "slot": null, "spot": 0, "day": 1}]
	st.expansion.seq = 1
	_on_state_changed(["expansion"])
	var crate: Carriable = ax.crates.get("fur-1")
	var sp: Array = ax.meta.crateSpots[0]
	_check(crate != null and Vector2(crate.global_position.x - float(sp[0]), crate.global_position.z - float(sp[1])).length() < 0.05, "Lieferkiste steht im Anbauflur (%s)" % (crate.global_position if crate else Vector3.ZERO), f)
	# tragen, falscher Platz, richtiger Platz
	var calls: Array = []
	fake_core = func(fn: String, args: Array) -> Dictionary:
		calls.append([fn, args])
		if fn == "company/expansion.installFurniture":
			return {"ok": true, "value": null if str(args[1]).begins_with("storage") else "Regal gehört in: Hardwarelager."}
		return {"ok": true, "value": true}
	player.set_flying(false)
	player.place(float(sp[0]) + 0.8, float(sp[1]), PI / 2.0)
	await _frames(3)
	player.pick_up(crate)
	_check(ax._slot_prompt("meeting:0").begins_with("Passt nicht") and ax._slot_prompt("storage:0").ends_with("hier aufstellen"), "mit Kiste in der Hand: „%s“ / „%s“" % [ax._slot_prompt("storage:0"), ax._slot_prompt("meeting:0")], f)
	# abstellen merkt sich der Kern
	player.drop()
	await _frames(2)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "core.placeCrate" and c[1][0] == "fur-1"), "abgestellte Kiste: Lage an den Kern (core.placeCrate)", f)
	player.pick_up(crate)
	(s0.ip as InteractPoint).interact()
	await _frames(3)
	_check(calls.any(func(c: Array) -> bool: return c[0] == "company/expansion.installFurniture" and c[1] == ["fur-1", "storage:0"]) and player.carried == null, "auf dem Stellplatz aufgestellt (Kern: installFurniture)", f)
	await _frames(2)
	_check((s0.fur as Node3D).visible and not (s0.marker as Node3D).visible and not (s0.shape as CollisionShape3D).disabled and not ax.crates.has("fur-1"), "Regal steht mit Kollision, Markierung und Kiste weg", f)
	# Werkbank → Montageplatz 2
	st.expansion.rooms.append("workshop-ext")
	st.expansion.furniture.append({"id": "fur-2", "type": "bench", "slot": "workshop-ext:0", "spot": 0, "day": 1})
	_on_state_changed(["expansion"])
	_check(ax.station.visible and ax.station_ip.interact_prompt(player) != "", "Werkbank aufgestellt → Montageplatz 2", f)
	fake_core = Callable()
	CoreClient.state = {}
	print("ANNEXTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bilder Anbau (G4b): alles angemietet und eingerichtet, eine Kiste im Flur
func _annexshots(dir: String) -> void:
	_testing = true
	DirAccess.make_dir_recursive_absolute(dir)
	var furn: Array = []
	for sid in annex.slots:
		furn.append({"id": "fur-%s" % sid, "type": annex.slots[sid].def.type, "slot": sid, "spot": 0, "day": 1})
	furn.append({"id": "fur-kiste", "type": "desk-set", "slot": null, "spot": 2, "day": 1})
	CoreClient.state = {"expansion": {"rooms": ["annex", "workshop-ext", "storage", "staff-office", "server-ext", "meeting", "training", "lounge"], "furniture": furn, "seq": 30}, "items": {}}
	_on_state_changed(["expansion", "items"])
	player.set_flying(false)
	player.place(30.0, 8.25, 0.0)
	for i in 30:
		await get_tree().process_frame
	var views := [
		{"name": "anbau_flur", "pos": Vector3(25.0, 1.7, 8.25), "look": Vector3(34.0, 1.2, 8.25)},
		{"name": "anbau_lager", "pos": Vector3(30.75, 1.7, 10.2), "look": Vector3(30.75, 0.9, 15.5)},
		{"name": "anbau_mitarbeiterbuero", "pos": Vector3(34.25, 1.7, 10.2), "look": Vector3(34.25, 0.8, 15.0)},
		{"name": "anbau_serverraum2", "pos": Vector3(27.8, 1.7, 6.3), "look": Vector3(25.5, 1.0, 1.0)},
		{"name": "anbau_besprechung", "pos": Vector3(30.25, 1.7, 6.5), "look": Vector3(30.25, 0.8, 2.0)},
		{"name": "anbau_werkstatt2", "pos": Vector3(25.0, 1.7, 10.2), "look": Vector3(28.5, 0.9, 13.0)},
		{"name": "empfang_lounge", "pos": Vector3(4.5, 1.6, 3.0), "look": Vector3(2.0, 0.6, 5.2)},
	]
	for v in views:
		var yp := _look(v)
		player.set_view(v.pos, yp.x, yp.y)
		for i in 40:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(dir.path_join("%s.png" % v.name))
		print("VEGSHOT %s" % v.name)
	get_tree().quit(0)


## G5b: Bedienpunkt am Arbeitsplatz-PC (Position aus dem Export des Stammgebäudes) → NexOS
func _computer_points() -> void:
	var meta: Variant = JSON.parse_string(FileAccess.get_file_as_string(CompanyInterior.META)) if FileAccess.file_exists(CompanyInterior.META) else null
	if not meta is Dictionary:
		return
	for it: Dictionary in meta.get("interactables", []):
		if str(it.id) == "pc-montage":
			# Werkstatt: Montageplatz öffnet die PC-Montage (wie im Hauptspiel)
			var pcm := InteractPoint.new()
			pcm.name = "PC_Montage"
			pcm.position = _edge_point(meta, float(it.x), float(it.z))
			pcm.reach = maxf(2.0, float(it.get("range", 2.4)))
			# G12: Kundengeräte aus der Geräteannahme abstellen/untersuchen (OfficeStations), sonst PC-Montage
			pcm.prompt_cb = func() -> String: return office.montage_prompt() if office else "PC-Montage öffnen"
			pcm.act_cb = func() -> void:
				if office:
					office.montage_act()
				else:
					open_tool("pcbuild", [])
			pcm.add_to_group("interactable")
			builder.root.add_child(pcm)
			continue
		if str(it.id) == "lab-laptop":
			# Netzwerk-Labor: Labor-Laptop öffnet das Labor (wie im Hauptspiel)
			var lab := InteractPoint.new()
			lab.name = "Labor_Laptop"
			lab.position = _edge_point(meta, float(it.x), float(it.z))
			lab.reach = maxf(2.0, float(it.get("range", 2.4)))
			lab.prompt_cb = func() -> String: return "Netzwerk-Labor öffnen"
			lab.act_cb = func() -> void: open_tool("netlab", [])
			lab.add_to_group("interactable")
			builder.root.add_child(lab)
			continue
		if str(it.id) == "monitoring":
			# Serverraum: Monitoring-Konsole öffnet den Server-Manager (wie im Hauptspiel)
			var mon := InteractPoint.new()
			mon.name = "Monitoring_Konsole"
			mon.position = _edge_point(meta, float(it.x), float(it.z))
			mon.reach = maxf(2.0, float(it.get("range", 2.4)))
			mon.prompt_cb = func() -> String: return "Server-Manager öffnen"
			mon.act_cb = func() -> void: open_tool("server", [])
			mon.add_to_group("interactable")
			builder.root.add_child(mon)
			continue
		if str(it.id) != "main-computer":
			continue
		var ip := InteractPoint.new()
		ip.name = "Arbeitsplatz_PC"
		# Schreibtisch am Fenster (Nordseite): Punkt an die Tischvorderkante, sonst verdeckt der Kollisionsquader des
		# Tisches (2 m hoch) die Sichtprüfung
		ip.position = Vector3(float(it.x), 0.95, float(it.z) - 0.55)
		ip.reach = maxf(2.0, float(it.get("range", 2.4)))
		ip.prompt_cb = func() -> String: return "Computer benutzen (NexOS)"
		ip.act_cb = func() -> void: open_os()
		ip.add_to_group("interactable")
		builder.root.add_child(ip)
	# G12: übrige Bedienpunkte (Info-Fenster, Zutrittskontrolle, Lieferung, Gespräche)
	office = OfficeStations.new()
	office.name = "OfficeStations"
	office.world = self
	add_child(office)
	office.setup(meta)


func open_os() -> void:
	if nexos == null or ui_open():
		return
	nexos.open()
	_ui_changed()


## G5b · NexOS mit echtem (DEV-)Kern (npm run godot:coretest nexostest): Bedienpunkt, Anmeldung, Apps mit Zählern,
## Post lesen, Ticket annehmen, Terminal, Fernwartung mit Befehl auf dem Kundensystem, Firma, Wissen, Notizen, Esc
func _nexos_button(id: String, fn: String) -> Button:
	if not nexos.windows.has(id):
		return null
	for b in (nexos.windows[id].content as Node).find_children("*", "Button", true, false):
		if b.has_meta("action") and str((b.get_meta("action") as Dictionary).get("fn", (b.get_meta("action") as Dictionary).get("ui", ""))).begins_with(fn):
			return b
	return null


func _nexos_text(id: String) -> String:
	var t := ""
	if not nexos.windows.has(id):
		return t
	for n in (nexos.windows[id].content as Node).find_children("*", "", true, false):
		if n is Label or n is Button:
			t += n.text + "\n"
		elif n is RichTextLabel:
			t += (n as RichTextLabel).get_parsed_text() + "\n"
	return t


func _nexostest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	# Fernwartungsauftrag anlegen und annehmen (Kern)
	var rt: Dictionary = await core_call("tickets/tickets.createTicket", ["net-static", "baeckerei-schmitz", true])
	var remote_id := str(rt.get("value", {}).get("id", "")) if rt.get("value") is Dictionary else ""
	var offen: Dictionary = await core_call("tickets/tickets.createTicket", ["net-static", "kanzlei-becker", true])
	var offen_id := str(offen.get("value", {}).get("id", "")) if offen.get("value") is Dictionary else ""
	await core_call("tickets/tickets.acceptTicket", [remote_id])
	# Bedienpunkt am Arbeitsplatz
	var ip := builder.root.get_node_or_null("Arbeitsplatz_PC") as InteractPoint
	player.set_flying(false)
	if ip:
		player.place(ip.global_position.x, ip.global_position.z - 1.1, PI)
	await _frames(20)
	_check(ip != null and ip.is_in_group("interactable") and player.prompt().contains("NexOS"), "Arbeitsplatz-PC: „%s“" % player.prompt(), f)
	if ip:
		ip.interact()
	await _wait_until(func() -> bool: return nexos._login != null, 8.0)
	_check(nexos.visible and ui_open() and nexos._login != null and nexos.apps.size() == 9, "NexOS mit Anmeldebildschirm und 9 Apps", f)
	await nexos.login()
	await _wait_until(func() -> bool: return (CoreClient.state.get("progress", {}).get("flags", []) as Array).has("login"), 8.0)
	_check(nexos.logged_in and nexos._login == null and (CoreClient.state.get("progress", {}).get("flags", []) as Array).has("login"), "angemeldet (Kern: Flag „login“)", f)
	# Post
	await nexos._load_desktop()
	var unread := nexos.badge_of("mail")
	await nexos.open_app("mail")
	var mails: Array = (nexos.windows.mail.content as Node).find_children("Eintrag_*", "Button", true, false)
	_check(mails.size() > 0 and unread > 0, "Posteingang: %d Nachrichten, %d ungelesen" % [mails.size(), unread], f)
	if mails.size() > 0:
		(mails[0] as Button).pressed.emit()
	await _wait_until(func() -> bool: return (CoreClient.state.get("readMails", []) as Array).size() > 0, 8.0)
	await nexos._load_desktop()
	_check((CoreClient.state.get("readMails", []) as Array).size() > 0 and nexos.badge_of("mail") == unread - 1 and _nexos_text("mail").contains("chef@nexus.local"), "Nachricht gelesen (Zähler %d → %d)" % [unread, nexos.badge_of("mail")], f)
	# Tickets: offene Anfrage annehmen
	await nexos.open_app("tickets")
	nexos.windows.tickets.ui.selected = offen_id
	await nexos.draw("tickets")
	var accept := _nexos_button("tickets", "tickets/tickets.acceptTicket")
	_check(accept != null and _nexos_text("tickets").contains("Aufgaben".to_upper()), "Ticket-Detail mit Aufgaben und „Auftrag annehmen“", f)
	if accept:
		accept.pressed.emit()
	var status_of := func(id: String) -> String:
		for t in CoreClient.state.get("tickets", []):
			if str(t.id) == id:
				return str(t.status)
		return ""
	await _wait_until(func() -> bool: return status_of.call(offen_id) == "in_bearbeitung", 8.0)
	_check(status_of.call(offen_id) == "in_bearbeitung", "Ticket über NexOS angenommen", f)
	# Terminal
	await nexos.open_app("terminal")
	await nexos._run_terminal(nexos.windows.terminal, "ipconfig")
	await nexos._run_terminal(nexos.windows.terminal, "ping 8.8.8.8 -n 1")
	var term := _nexos_text("terminal")
	_check(term.contains("IPv4-Adresse") and term.contains("Antwort von 8.8.8.8"), "Terminal: ipconfig und ping (mit Pausen aus dem Kern)", f)
	# Fernwartung: aus dem Ticket starten, Befehl auf dem Kundensystem
	nexos.windows.tickets.ui.selected = remote_id
	await nexos.draw("tickets")
	var start := _nexos_button("tickets", "remote:")
	_check(start != null, "Ticket bietet „Fernwartung starten“", f)
	if start:
		start.pressed.emit()
	await _wait_until(func() -> bool: return nexos.windows.has("remote") and _nexos_text("remote").contains("verbunden mit"), 8.0)
	await nexos._run_remote(nexos.windows.remote, "ipconfig")
	var rtext := _nexos_text("remote")
	var connected := false
	for t in CoreClient.state.get("tickets", []):
		if str(t.id) == remote_id and t.get("remote") is Dictionary:
			connected = bool(t.remote.get("connected", false))
	_check(connected and rtext.contains("verbunden mit") and rtext.contains("IPv4"), "Fernwartung verbunden, Befehl auf dem Kundensystem ausgeführt", f)
	# Firma, Wissen, Notizen, Datenträger
	await nexos.open_app("company")
	_check(_nexos_text("company").contains("Firmenkapital") and _nexos_text("company").contains(CoreClient.format_money(float(CoreClient.state.company.money)).split(" ")[0]), "Firmenübersicht mit Kapital", f)
	await nexos.open_app("knowledge")
	var arts: Array = (nexos.windows.knowledge.content as Node).find_children("Eintrag_*", "Button", true, false)
	_check(arts.size() >= 5, "Wissensdatenbank: %d Artikel" % arts.size(), f)
	await nexos.open_app("notes")
	var te := (nexos.windows.notes.content as Node).get_node_or_null("Notizen") as TextEdit
	if te:
		te.text = "Router neu starten – Testnotiz"
		te.text_changed.emit()
	await _wait_until(func() -> bool: return str(CoreClient.state.get("notes", "")) == "Router neu starten – Testnotiz", 8.0)
	_check(str(CoreClient.state.get("notes", "")) == "Router neu starten – Testnotiz", "Notizen im Spielstand gespeichert", f)
	await nexos.open_app("datenanalyse")
	_check(_nexos_text("datenanalyse").contains("Datenträger"), "Datenträger-Analyse geöffnet", f)
	# Bilder für die Doku (nur mit Fenster: --shots=ORDNER)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			for app in ["tickets", "terminal", "remote", "mail"]:
				nexos.open_app(app)
				nexos.windows[app].panel.position = Vector2(240, 20)
				await _frames(30)
				get_viewport().get_texture().get_image().save_png(dir.path_join("nexos_%s.png" % app))
	# Esc meldet ab, Fenster bleiben
	escape()
	await _frames(2)
	_check(not nexos.visible and not ui_open() and nexos.windows.size() == 8, "Esc meldet ab (Fenster bleiben offen wie bei gesperrter Sitzung)", f)
	print("NEXOSTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Tab: Firmenmenü öffnen/schließen (wie im Hauptspiel; nicht während anderer Fenster)
func toggle_company_menu() -> void:
	if company_menu == null:
		return
	if company_menu.visible:
		company_menu.close()
		return
	if ui_open() or driving != null:
		return
	company_menu.open()
	_ui_changed()


## G5c · Firmenmenü mit echtem (DEV-)Kern (npm run godot:coretest companytest): alle Bereiche, Raum anmieten,
## Auswahlfeld (live), Ticket annehmen über die Ansicht des Hauptspiels, Tab
func _menu_buttons() -> Array:
	return company_menu._content.find_children("*", "Button", true, false).filter(func(b: Button) -> bool: return b.has_meta("action"))


func _menu_text() -> String:
	var t := ""
	for n in company_menu._content.find_children("*", "", true, false):
		if n is Label or n is Button:
			t += n.text + "\n"
	return t


func _companytest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	await core_call("dev/cheats.setMoney", [250000])
	await core_call("dev/cheats.setLevel", [3])
	await core_call("dev/cheats.setReputation", [90])
	var offen: Dictionary = await core_call("tickets/tickets.createTicket", ["net-static", "kanzlei-becker", true])
	var offen_id := str(offen.get("value", {}).get("id", "")) if offen.get("value") is Dictionary else ""
	toggle_company_menu()
	await _wait_until(func() -> bool: return _menu_text().contains("Firmenkapital"), 8.0)
	_check(company_menu.visible and ui_open() and company_menu.nav.size() == 12 and _menu_text().contains("Firmenkapital"), "Tab öffnet das Firmenmenü (12 Bereiche, Dashboard mit Kennzahlen)", f)
	_check(company_menu._content.find_children("*", "TextureRect", true, false).size() >= 1, "Kapitalverlauf als Diagramm (SVG aus dem Kern)", f)
	var broken: Array = []
	for n: Dictionary in company_menu.nav:
		await company_menu.show_section(str(n.id), true)
		if _menu_text().contains("konnte nicht angezeigt") or _menu_text().strip_edges() == "":
			broken.append(n.id)
	_check(broken.is_empty(), "alle 12 Bereiche werden gezeichnet %s" % [broken], f)
	# Firmenentwicklung: Raum anmieten (Klick-Handler der HTML-Ansicht im Kern)
	await company_menu.show_section("development", true)
	var lease: Button = null
	for b: Button in _menu_buttons():
		if b.text.begins_with("Anmieten") and not b.disabled:
			lease = b
			break
	var rooms_before := (CoreClient.state.get("expansion", {}).get("rooms", []) as Array).size()
	_check(lease != null, "Firmenentwicklung bietet „Anmieten“ (%s)" % (lease.text if lease else "–"), f)
	if lease:
		lease.pressed.emit()
	await _wait_until(func() -> bool: return (CoreClient.state.get("expansion", {}).get("rooms", []) as Array).size() > rooms_before, 8.0)
	_check((CoreClient.state.get("expansion", {}).get("rooms", []) as Array).size() > rooms_before and _menu_text().contains("✓ Angemietet"), "Raum angemietet – Ansicht aktualisiert", f)
	# Finanzen: Auswahlfeld mit Live-Ereignis
	await company_menu.show_section("finance", true)
	var opts: Array = company_menu._content.find_children("*", "OptionButton", true, false)
	var before := _menu_text()
	if not opts.is_empty():
		var ob: OptionButton = opts[0]
		ob.select(mini(1, ob.item_count - 1))
		ob.item_selected.emit(mini(1, ob.item_count - 1))
	await get_tree().create_timer(1.0).timeout
	_check(not opts.is_empty() and _menu_text() != before, "Finanzen: Auswahl ändert die Ansicht (Ereignis im Kern)", f)
	# Aufträge: Ticket annehmen über das Ticket-Board des Hauptspiels
	await company_menu.show_section("orders", true)
	var picked := false
	for b: Button in _menu_buttons():
		if b.text.contains("T-") and b.text.contains("Kanzlei"):
			b.pressed.emit()
			picked = true
			break
	await get_tree().create_timer(0.8).timeout
	var accept: Button = null
	for b: Button in _menu_buttons():
		if b.text == "Auftrag annehmen":
			accept = b
	_check(accept != null, "Aufträge: Ticket gewählt, „Auftrag annehmen“ (%s)" % picked, f)
	if accept:
		accept.pressed.emit()
	var st_of := func() -> String:
		for t in CoreClient.state.get("tickets", []):
			if str(t.id) == offen_id:
				return str(t.status)
		return ""
	await _wait_until(func() -> bool: return st_of.call() == "in_bearbeitung", 8.0)
	_check(st_of.call() == "in_bearbeitung", "Ticket über das Firmenmenü angenommen", f)
	# Bilder (nur mit Fenster: --shots=ORDNER)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			for sec in ["dashboard", "orders", "finance", "development", "wholesale", "employees"]:
				await company_menu.show_section(sec, true)
				await _frames(20)
				get_viewport().get_texture().get_image().save_png(dir.path_join("firmenmenue_%s.png" % sec))
	# Tab schließt
	var ev := InputEventKey.new()
	ev.keycode = KEY_TAB
	ev.pressed = true
	company_menu._input(ev)
	await _frames(2)
	_check(not company_menu.visible and not ui_open(), "Tab schließt das Firmenmenü", f)
	print("COMPANYTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Werkzeugfenster öffnen (z. B. „server“ mit Modus) – auch über NexOS oder ein Ticket
func open_tool(kind: String, args: Array = []) -> void:
	if tool_panel == null or tool_panel.visible:
		return
	tool_panel.open(kind, args)
	_ui_changed()


## G5d · Server-Manager mit echtem (DEV-)Kern (npm run godot:coretest servertest): Monitoring-Konsole im Serverraum,
## Klassen-Brücke, Modulwechsel, Linux-Konsole mit Enter, Esc, Öffnen aus NexOS
func _tool_text() -> String:
	var t := ""
	for n in tool_panel._content.find_children("*", "", true, false):
		if n is Label or n is Button:
			t += n.text + "\n"
		elif n is RichTextLabel:
			t += (n as RichTextLabel).get_parsed_text() + "\n"
	return t


func _tool_button(label: String) -> Button:
	for b in tool_panel._content.find_children("*", "Button", true, false):
		if b.has_meta("action") and (b as Button).text.begins_with(label):
			return b
	return null


func _servertest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	var ip := builder.root.get_node_or_null("Monitoring_Konsole") as InteractPoint
	player.set_flying(false)
	if ip:
		_approach(ip)
	await _frames(20)
	_check(ip != null and player.prompt().contains("Server-Manager"), "Serverraum: „%s“" % player.prompt(), f)
	if ip:
		ip.interact()
	await _wait_until(func() -> bool: return _tool_text().contains("Server-Manager"), 8.0)
	_check(tool_panel.visible and ui_open() and _tool_text().contains("Server-Manager") and _tool_text().contains("Eigene Server"), "Server-Manager geöffnet (Oberfläche des Hauptspiels über die Brücke)", f)
	var ad := _tool_button("Benutzer & Gruppen")
	if ad:
		ad.pressed.emit()
	await _wait_until(func() -> bool: return _tool_text().contains("Konto anlegen"), 8.0)
	_check(ad != null and _tool_text().contains("Konto anlegen"), "Modul „Benutzer & Gruppen“ (Active Directory) gewählt", f)
	await _wait_until(func() -> bool: return _tool_button("Eigene Server") != null, 8.0)
	var own := _tool_button("Eigene Server")
	if own:
		own.pressed.emit()
	await _wait_until(func() -> bool: return _tool_button("Linux") != null, 8.0)
	var lx := _tool_button("Linux")
	if lx:
		lx.pressed.emit()
	await _wait_until(func() -> bool: return tool_panel._content.find_child("Konsoleneingabe", true, false) != null, 8.0)
	var inp := tool_panel._content.find_child("Konsoleneingabe", true, false) as LineEdit
	_check(inp != null, "Linux-Konsole mit Eingabe", f)
	if inp:
		inp.text = "hostname"
		inp.text_submitted.emit("hostname")
	await _wait_until(func() -> bool: return _tool_text().contains("$ hostname"), 8.0)
	_check(_tool_text().contains("$ hostname") and _tool_text().to_lower().contains("lnx-01"), "Befehl mit Enter auf dem Linux-Server ausgeführt", f)
	escape()
	await _frames(3)
	_check(not tool_panel.visible and not ui_open(), "Esc schließt den Server-Manager", f)
	# aus NexOS (Serververwaltung → Übungen)
	nexos.open_tool.call("server", ["exercise"])
	await _wait_until(func() -> bool: return _tool_text().contains("Übungen"), 8.0)
	_check(tool_panel.visible and _tool_text().contains("Übungen"), "aus NexOS geöffnet (Übungen)", f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			await _frames(20)
			get_viewport().get_texture().get_image().save_png(dir.path_join("server_manager.png"))
	escape()
	print("SERVERTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## G12 · Bedienpunkte im Büro mit echtem (DEV-)Kern (npm run godot:coretest officetest): Empfangsrechner, Rack,
## Zutrittskontrolle mit Tür, Kaffee, Diagnose-PC mit RAM-Test, Lieferung einlagern, F-Zweitaktion, Raumbesuch
func _office_btn(text: String) -> Button:
	for b: Button in office.panel.buttons:
		if b.text.contains(text):
			return b
	return null


func _office_use(id: String) -> InteractPoint:
	var ip := office.points.get(id) as InteractPoint
	if ip:
		_approach(ip)
		await _frames(12)
		ip.interact()
	return ip


func _flags() -> Array:
	return CoreClient.state.get("progress", {}).get("flags", [])


func _officetest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online and office != null, 8.0)
	player.set_flying(false)
	var exp := ["reception-pc", "coffee", "lab-router", "lab-switch", "lab-ap", "lab-rack", "lab-console", "socket-B-01", "socket-B-02", "socket-B-03", "rack-R01", "rack-R02", "rack-R03", "ups", "climate", "badge-reader", "drawer-pedestal", "free-desks", "goals-board", "printer", "diag-pc", "drawer-workbench", "hw-case", "old-pcs", "parts-shelf", "bench-parts", "visitor", "lab-laptop", "monitoring", "parcel-station"]
	var missing := exp.filter(func(id: String) -> bool: return not office.points.has(id))
	_check(missing.is_empty(), "alle Bedienpunkte des Hauptspiels vorhanden (fehlen: %s)" % ", ".join(missing), f)
	# Empfangsrechner
	var ip := await _office_use("reception-pc")
	_check(ip != null, "Empfangsrechner: „%s“" % player.prompt(), f)
	await _wait_until(func() -> bool: return office.panel.visible, 6.0)
	_check(office.panel.visible and ui_open() and office.panel._title.text.contains("Besucherverwaltung"), "Besucherverwaltung im Info-Fenster", f)
	_check(_ui_text(office.panel).contains("LERNEN"), "Lern-Hinweis wird angezeigt", f)
	escape()
	await _frames(3)
	_check(not office.panel.visible and not ui_open(), "Esc schließt das Info-Fenster", f)
	# Rack
	await _office_use("rack-R01")
	await _wait_until(func() -> bool: return office.panel.visible, 6.0)
	_check(office.panel._title.text == "Serverschrank R01" and _ui_text(office.panel).contains("SW-CORE"), "Rack R01 mit Geräten", f)
	office.panel.close()
	# Zutrittskontrolle
	_check(office.server_door != null and office.server_door.locked and office.server_door.interact_prompt(player).contains("Zugangskarte"), "Serverraum ohne Freigabe verriegelt", f)
	await _office_use("badge-reader")
	await _wait_until(func() -> bool: return _flags().has("serverroom-unlocked"), 6.0)
	_check(office.server_door != null and not office.server_door.locked and _flags().has("serverroom-unlocked"), "Zugangskarte: Tür frei, Mission „Serverraum“ erfüllt", f)
	# Raumbesuch
	player.place(20.5, 3.2, PI)
	await _wait_until(func() -> bool: return (CoreClient.state.get("progress", {}).get("visitedRooms", []) as Array).has("serverroom"), 6.0)
	_check((CoreClient.state.get("progress", {}).get("visitedRooms", []) as Array).has("serverroom"), "Raumbesuch an den Kern gemeldet (Mission „Rundgang“)", f)
	# Kaffee
	await _office_use("coffee")
	await _wait_until(func() -> bool: return player.boost > 1.0, 6.0)
	_check(player.boost > 1.0 and office.points.coffee.interact_prompt(player).contains("Noch einen"), "Kaffee: schneller unterwegs (×%.2f)" % player.boost, f)
	# Diagnose-PC: RAM-Test
	await _office_use("diag-pc")
	await _wait_until(func() -> bool: return _office_btn("DDR4") != null, 6.0)
	var b := _office_btn("DDR4")
	_check(b != null, "Diagnose-PC: Prüfling wählbar", f)
	if b:
		b.pressed.emit()
	await _wait_until(func() -> bool: return _office_btn("Test starten") != null or _office_btn("Test wiederholen") != null, 6.0)
	b = _office_btn("Test")
	if b:
		b.pressed.emit()
	await _wait_until(func() -> bool: return _flags().has("tested:ram-ddr4-8"), 6.0)
	_check(_flags().has("tested:ram-ddr4-8") and office.panel.visible and _ui_text(office.panel).contains("PROTOKOLL"), "RAM-Test mit Protokoll (Mission „RAM-Test“)", f)
	office.panel.close()
	# Lieferung: Karton am Empfang → Ersatzteillager
	await core_call("store.setFlag", ["delivery-arrived"])
	await _wait_until(func() -> bool: return office.delivery != null, 6.0)
	_check(office.delivery != null, "Lieferkarton steht am Empfang", f)
	if office.delivery:
		player.pick_up(office.delivery)
	var shelf_ip := office.points.get("parts-shelf") as InteractPoint
	if shelf_ip:
		_approach(shelf_ip)
		await _frames(12)
		_check(shelf_ip.interact_prompt(player) == "Lieferung einlagern", "Ersatzteillager: „%s“" % shelf_ip.interact_prompt(player), f)
		shelf_ip.interact()
	await _wait_until(func() -> bool: return _flags().has("delivery-stored"), 6.0)
	_check(_flags().has("delivery-stored") and player.carried == null and int(CoreClient.state.get("inventory", {}).get("ssd-1tb", 0)) >= 2, "Lieferung eingelagert (Bestand im Kern)", f)
	# Zweitaktion mit F am Labor-Laptop
	var lab := office.points.get("lab-laptop") as InteractPoint
	if lab:
		_approach(lab)
		await _frames(12)
		_check(player.prompt().contains("F – Topologie"), "Labor-Laptop: „%s“" % player.prompt(), f)
		lab.secondary()
	await _wait_until(func() -> bool: return office.panel.visible, 6.0)
	_check(office.panel._title.text == "Labor-Topologie", "F: Labor-Topologie", f)
	office.panel.close()
	# Paketstation (Stadt, Gewerbestraße)
	await _office_use("parcel-station")
	await _wait_until(func() -> bool: return office.panel.visible, 6.0)
	_check(office.panel._title.text == "PaketBox 24/7" and _ui_text(office.panel).contains("Tragfähigkeit"), "Paketstation: Terminal bedienbar („%s“)" % office.panel._title.text, f)
	office.panel.close()
	# Kundengerät aus der Geräteannahme: Theke → tragen → Montageplatz → untersuchen
	var spec: Dictionary = {}
	for n in 30:
		var sr := await core_call("repair/devices.generateDeviceSpec", ["g12-%d" % n])
		if sr.get("value") is Dictionary and str(sr.value.get("type", "")) == "laptop":
			spec = sr.value
			break
	_check(not spec.is_empty(), "Gerätedaten (Notebook) erzeugt", f)
	var day := int(CoreClient.state.get("time", {}).get("day", 1))
	var ar := await core_call("repair/devices.acceptDevice", ["baeckerei-schmitz", spec, {"description": "Notebook startet nicht mehr richtig", "damages": spec.get("damages", []), "accessories": spec.get("accessories", []), "priority": "normal", "dueDay": day + 3}])
	var dev_id := str(ar.get("value", {}).get("device", {}).get("id", "")) if ar.get("value") is Dictionary else ""
	_check(dev_id != "", "Gerät angenommen (%s)" % str(ar.get("value", ar.get("error", ""))).left(80), f)
	await _wait_until(func() -> bool: return office.devices.has(dev_id), 6.0)
	var sd := office.devices.get(dev_id) as ShopDevice
	_check(sd != null and sd.global_position.distance_to(Vector3(6.96, 1.12, 3.4)) < 1.5, "Gerät liegt an der Empfangstheke", f)
	if sd:
		player.place(sd.global_position.x - 0.8, sd.global_position.z, 0.0)
		player.pick_up(sd)
		await _frames(6)
		await _wait_until(func() -> bool: return str(CoreClient.state.get("items", {}).get(dev_id, {}).get("loc", "")) == "hand", 6.0)
		_check(str(CoreClient.state.get("items", {}).get(dev_id, {}).get("loc", "")) == "hand", "Kern: Gerät in der Hand", f)
		var pcm := builder.root.get_node_or_null("PC_Montage") as InteractPoint
		_check(pcm != null and pcm.interact_prompt(player) == "Kundengerät auf den Montageplatz stellen", "Montageplatz: „%s“" % (pcm.interact_prompt(player) if pcm else "–"), f)
		if pcm:
			pcm.interact()
			await _wait_until(func() -> bool: return office._device_on_bench() == dev_id, 6.0)
			_check(player.carried == null and office._device_on_bench() == dev_id, "Gerät steht auf dem Montageplatz (Kern)", f)
			_check(pcm.interact_prompt(player) == "Kundengerät untersuchen", "Montageplatz: „%s“" % pcm.interact_prompt(player), f)
			pcm.interact()
			await _wait_until(func() -> bool: return office.panel.visible, 6.0)
			_check(office.panel.visible and _ui_text(office.panel).contains(str(spec.get("serial", "?"))), "Gerätekarte offen („%s“)" % office.panel._title.text, f)
			office.panel.close()
			var stage := ""
			for d: Dictionary in CoreClient.state.get("devices", {}).get("list", []):
				if str(d.id) == dev_id:
					stage = str(d.stage)
			_check(stage in ["diagnose", "angenommen"], "Gerätestatus im Kern: %s" % stage, f)
			_check(sd.secondary_prompt() == "Gerätekarte", "F am Gerät: Gerätekarte", f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			await _office_use("goals-board")
			await _frames(20)
			get_viewport().get_texture().get_image().save_png(dir.path_join("buero_info.png"))
			office.panel.close()
	print("OFFICETEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


func _ui_text(n: Node) -> String:
	var t := ""
	for c in n.find_children("*", "", true, false):
		if c is Label or c is Button:
			t += c.text + "\n"
	return t


## G5e · Keller-Oberfläche mit echtem (DEV-)Kern (npm run godot:coretest kelleruitest): Kauf, Bedienpunkt im Keller,
## alle Reiter der Oberfläche des Hauptspiels, Esc
func _kelleruitest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	await core_call("dev/cheats.setMoney", [500000])
	await core_call("dev/cheats.setLevel", [10])
	await core_call("dev/cheats.setReputation", [90])
	var buy: Dictionary = await core_call("underground/underground.buyBasement", [])
	await _wait_until(func() -> bool: return bool(CoreClient.state.get("underground", {}).get("owned", false)), 8.0)
	_check(bool(CoreClient.state.get("underground", {}).get("owned", false)), "Keller gekauft (%s)" % str(buy.get("value")), f)
	await keller.refresh()
	await _frames(5)
	# Bedienpunkt am Kellerrechner → Oberfläche (Reiter Marktplatz)
	var pc: InteractPoint = null
	for n in get_tree().get_nodes_in_group("interactable"):
		if n is InteractPoint and str(n.name).contains("ug-computer"):
			pc = n
	if pc:
		pc.interact()
	else:
		keller.open_ui.emit("market")
	await _wait_until(func() -> bool: return _tool_text().contains("Marktplatz"), 8.0)
	_check(tool_panel.visible and tool_panel.kind == "keller" and _tool_text().contains("Marktplatz") and _tool_text().contains("Wallet"), "Kellerrechner öffnet die Keller-Oberfläche (%s)" % ("Bedienpunkt" if pc else "Signal"), f)
	var seen: Array = []
	for tab in ["Lager", "Arbeitsbank", "Nacht & Beute", "Wallet", "Zugriff", "Ausbau", "Protokoll", "Ausrüstung", "Bestellungen"]:
		await _wait_until(func() -> bool: return _tool_button(tab) != null, 4.0)
		var b := _tool_button(tab)
		if b == null:
			continue
		b.pressed.emit()
		await get_tree().create_timer(0.4).timeout
		if not _tool_text().contains("konnte nicht angezeigt"):
			seen.append(tab)
	_check(seen.size() == 9, "alle Reiter gezeichnet: %s" % [seen], f)
	var logb := _tool_button("Protokoll")
	if logb:
		logb.pressed.emit()
	await _wait_until(func() -> bool: return _tool_text().contains("Keller übernommen"), 8.0)
	_check(_tool_text().contains("Keller übernommen"), "Protokoll mit Eintrag des Kerns („Keller übernommen“)", f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			var mk := _tool_button("Marktplatz")
			if mk:
				mk.pressed.emit()
			await get_tree().create_timer(1.0).timeout
			get_viewport().get_texture().get_image().save_png(dir.path_join("keller_marktplatz.png"))
	escape()
	await _frames(3)
	_check(not tool_panel.visible and not ui_open(), "Esc schließt die Keller-Oberfläche", f)
	print("KELLERUITEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## G5d · Netzwerk-Labor mit echtem (DEV-)Kern (npm run godot:coretest netlabtest): Labor-Laptop, Arbeitsfläche als
## SVG mit Trefferflächen, Gerät aus der Palette, Ziehen per Maus (Godot-Ereignisse), Kabel, Esc
func _netlab_map() -> TextureRect:
	return tool_panel._content.find_child("Arbeitsflaeche", true, false) as TextureRect


func _netlabtest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	var ip := builder.root.get_node_or_null("Labor_Laptop") as InteractPoint
	player.set_flying(false)
	if ip:
		_approach(ip)
	await _frames(20)
	var prompt := player.prompt()
	if ip and prompt.contains("Netzwerk-Labor"):
		ip.interact()
	else:
		open_tool("netlab", [])
	await _wait_until(func() -> bool: return _netlab_map() != null, 8.0)
	_check(prompt.contains("Netzwerk-Labor") and tool_panel.visible and _netlab_map() != null, "Labor-Laptop („%s“) öffnet das Labor mit Arbeitsfläche" % prompt, f)
	var map := _netlab_map()
	var regions: Array = (map.get_meta("svgmap") as Dictionary).regions if map else []
	_check(regions.size() >= 2 and _tool_text().contains("Verbindungstest"), "Arbeitsfläche: %d Geräte/Kabel als Trefferflächen, Seitenleiste" % regions.size(), f)
	# Freies Labor, Gerät aus der Palette
	var free := _tool_button("Freies Labor")
	if free:
		free.pressed.emit()
	await get_tree().create_timer(0.6).timeout
	var before := ((_netlab_map().get_meta("svgmap") as Dictionary).regions as Array).size() if _netlab_map() else 0
	var pc := _tool_button("PC Client-PC")
	if pc:
		pc.pressed.emit()
	await _wait_until(func() -> bool: return _netlab_map() != null and ((_netlab_map().get_meta("svgmap") as Dictionary).regions as Array).size() > before, 8.0)
	map = _netlab_map()
	regions = (map.get_meta("svgmap") as Dictionary).regions if map else []
	_check(regions.size() > before, "Client-PC aus der Palette hinzugefügt (%d → %d)" % [before, regions.size()], f)
	# Ziehen mit der Maus: Drücken auf dem Gerät, Loslassen 150 px weiter rechts
	await _frames(5)
	map = _netlab_map()
	var b: Dictionary = map.get_meta("svgmap")
	var reg: Dictionary = (b.regions as Array)[-1]
	var sc := minf(map.size.x / float(b.w), map.size.y / float(b.hgt))
	var off := (map.size - Vector2(float(b.w), float(b.hgt)) * sc) / 2.0
	var p0 := off + Vector2(float(reg.x) + float(reg.w) / 2.0, float(reg.y) + float(reg.hgt) / 2.0) * sc
	var down := InputEventMouseButton.new()
	down.button_index = MOUSE_BUTTON_LEFT
	down.pressed = true
	down.position = p0
	map.gui_input.emit(down)
	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_LEFT
	up.pressed = false
	up.position = p0 + Vector2(150.0 * sc, 0)
	map.gui_input.emit(up)
	await get_tree().create_timer(1.2).timeout
	var moved := false
	for r: Dictionary in ((_netlab_map().get_meta("svgmap") as Dictionary).regions as Array):
		if absf(float(r.x) - (float(reg.x) + 150.0)) < 3.0 and absf(float(r.y) - float(reg.y)) < 3.0:
			moved = true
	_check(moved, "Gerät mit der Maus verschoben (Ziehen auf der SVG-Fläche)", f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			var ex := _tool_button("Übungen")
			if ex:
				ex.pressed.emit()
			await get_tree().create_timer(1.0).timeout
			get_viewport().get_texture().get_image().save_png(dir.path_join("netzwerklabor.png"))
	escape()
	await _frames(3)
	_check(not tool_panel.visible and not ui_open(), "Esc schließt das Labor", f)
	print("NETLABTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## Bedienpunkt auf Möbeln: liegt der Punkt in einem Kollisionsquader (2 m hoch), an dessen nächste Kante rücken
## (15 cm davor, Höhe 1 m) – sonst verdeckt der Quader die Sichtprüfung der Figur
func _edge_point(meta: Dictionary, x: float, z: float) -> Vector3:
	var room := builder.room_at(x, z)
	for k: Dictionary in meta.get("colliders", []):
		var x0 := float(k.minX)
		var x1 := float(k.maxX)
		var z0 := float(k.minZ)
		var z1 := float(k.maxZ)
		if x > x0 and x < x1 and z > z0 and z < z1:
			# Kanten nach Abstand; die erste, deren Punkt im selben Raum liegt (Wandgeräte: nicht hinter die Wand)
			var cands := [[x - x0, Vector2(x0 - 0.15, z)], [x1 - x, Vector2(x1 + 0.15, z)], [z - z0, Vector2(x, z0 - 0.15)], [z1 - z, Vector2(x, z1 + 0.15)]]
			cands.sort_custom(func(a: Array, b: Array) -> bool: return float(a[0]) < float(b[0]))
			for c: Array in cands:
				var q: Vector2 = c[1]
				if builder.room_at(q.x, q.y) == room:
					return Vector3(q.x, 1.0, q.y)
			break
	return Vector3(x, 1.0, z)


## Test: von der freien Seite an einen Bedienpunkt herantreten (1 m davor, Blick zum Punkt)
func _approach(ip: Node3D) -> void:
	var p := ip.global_position
	var best := Vector3(0, 0, 1)
	var free_ := func(q: Vector3) -> bool:
		var space := get_world_3d().direct_space_state
		var pq := PhysicsPointQueryParameters3D.new()
		pq.position = Vector3(q.x, 1.0, q.z)
		return builder.room_at(q.x, q.z) != "" and space.intersect_point(pq, 1).is_empty()
	for dir in [Vector3(1, 0, 0), Vector3(-1, 0, 0), Vector3(0, 0, 1), Vector3(0, 0, -1)]:
		if free_.call(p + dir * 1.0):
			best = dir
			break
	var stand := p + best * 1.0
	player.place(stand.x, stand.z, atan2(best.x, best.z))


## G5d · PC-Montage mit echtem (DEV-)Kern (npm run godot:coretest pcbuildtest): Montageplatz in der Werkstatt, PC-Bau
## beginnen, Arbeitsschritte, Teileliste, „Zum Großhandel“ → Firmenmenü, Esc
func _pcbuildtest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	var ip := builder.root.get_node_or_null("PC_Montage") as InteractPoint
	player.set_flying(false)
	if ip:
		_approach(ip)
	await _frames(20)
	var prompt := player.prompt()
	_check(ip != null and prompt.contains("PC-Montage"), "Werkstatt: „%s“" % prompt, f)
	if ip:
		ip.interact()
	else:
		open_tool("pcbuild", [])
	await _wait_until(func() -> bool: return _tool_text().contains("PC-Montage"), 8.0)
	_check(tool_panel.visible and tool_panel.kind == "pcbuild" and _tool_text().contains("Montageplatz") and not _tool_text().contains("3D-Vorschau nicht"), "PC-Montage geöffnet (Teileliste statt WebGL-Vorschau)", f)
	var start := _tool_button("PC-Bau beginnen")
	if start:
		start.pressed.emit()
	await _wait_until(func() -> bool: return CoreClient.state.get("pcBuild") != null, 8.0)
	_check(CoreClient.state.get("pcBuild") != null, "PC-Bau begonnen (Kern: pcBuild)", f)
	await get_tree().create_timer(0.6).timeout
	_check(_tool_button("Gehäuse") != null or _tool_text().contains("Gehäuse"), "Arbeitsschritte sichtbar", f)
	# G12: 3D-Vorschau und Modell auf dem Montageplatz – Gehäuse, Mainboard und Grafikkarte einbauen (Bauzustand im Kern)
	_check(tool_panel.preview != null and tool_panel.preview.is_inside_tree(), "3D-Vorschau im Montage-Fenster", f)
	var b: Dictionary = (CoreClient.state.get("pcBuild", {}) as Dictionary).duplicate(true)
	b.parts["case"] = "case-midi"
	b.parts["mainboard"] = "mb-b650"
	b.parts["gpu"] = "gpu-4060"
	await core_call("store.setPcBuild", [b])
	await _wait_until(func() -> bool: return bench_pc != null and bench_pc.part_count > 10, 8.0)
	tool_panel._refresh_model()
	await _wait_until(func() -> bool: return tool_panel.preview_model.part_count > 10, 8.0)
	_check(tool_panel.preview_model.part_count > 10 and bench_pc != null and bench_pc.part_count == tool_panel.preview_model.part_count, "PC-Modell: %d Teile in der Vorschau, %d auf dem Montageplatz" % [tool_panel.preview_model.part_count, bench_pc.part_count if bench_pc else 0], f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			await get_tree().create_timer(1.0).timeout
			get_viewport().get_texture().get_image().save_png(dir.path_join("pc_montage.png"))
	var shop := _tool_button("Zum Großhandel")
	if shop == null:
		shop = _tool_button("Großhandel")
	if shop:
		shop.pressed.emit()
	await _wait_until(func() -> bool: return company_menu.visible, 8.0)
	_check(not tool_panel.visible and company_menu.visible and company_menu.section == "wholesale", "„Zum Großhandel“ → Firmenmenü, Bereich Großhandel", f)
	escape()
	await _frames(3)
	_check(not ui_open(), "Esc schließt", f)
	print("PCBUILDTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## G5e · Charakter-Editor mit echtem (DEV-)Kern (npm run godot:coretest avatartest): Pausemenü, Optionen aus dem Kern,
## Vorschau (Mensch aus G8), Auswahl ändern, Statur-Regel, gesperrte Kleidung, Speichern im Spielstand, Esc
func _avatar_value(key: String) -> String:
	var row := avatar_editor._options.find_child("Zeile_%s" % key, true, false)
	var l := row.find_child("Wert", true, false) as Label if row else null
	return l.text if l else ""


func _avatartest() -> void:
	var f: Array[String] = []
	await _wait_until(func() -> bool: return CoreClient.online, 8.0)
	menu.open_pause()
	await _frames(3)
	var btn: Button = null
	for b in menu.find_children("*", "Button", true, false):
		if (b as Button).text == "Charakter anpassen":
			btn = b
	_check(btn != null and not btn.disabled, "Pausemenü: „Charakter anpassen“", f)
	if btn:
		btn.pressed.emit()
	await _wait_until(func() -> bool: return avatar_editor.human != null, 8.0)
	_check(avatar_editor.visible and avatar_editor.human != null and avatar_editor._options.get_child_count() > 20 and ui_open(), "Editor mit %d Optionen und Vorschau-Figur" % avatar_editor._options.get_child_count(), f)
	# Frisur weiterschalten
	var before := _avatar_value("hair")
	var row := avatar_editor._options.find_child("Zeile_hair", true, false)
	var next_btn: Button = row.get_child(row.get_child_count() - 1) if row else null
	if next_btn:
		next_btn.pressed.emit()
	await _wait_until(func() -> bool: return _avatar_value("hair") != before, 8.0)
	_check(_avatar_value("hair") != before, "Frisur: %s → %s" % [before, _avatar_value("hair")], f)
	# Statur „w“ setzt den Bart zurück (Regel aus dem Kern)
	await avatar_editor._apply_call("core.avatarSet", [avatar_editor.look, "beard", "vollbart"])
	await avatar_editor._apply_call("core.avatarSet", [avatar_editor.look, "figure", "w"])
	_check(str(avatar_editor.look.figure) == "w" and str(avatar_editor.look.beard) == "keiner", "Statur weiblich setzt den Bart zurück", f)
	# gesperrte Business-Kleidung (Mantel ab Stufe 4) → Speichern gesperrt
	await avatar_editor._apply_call("core.avatarSet", [avatar_editor.look, "top", "mantel"])
	_check(avatar_editor._save_btn.disabled and avatar_editor._status.text.contains("stufe 4"), "Mantel gesperrt: „%s“" % avatar_editor._status.text, f)
	await avatar_editor._apply_call("core.avatarSet", [avatar_editor.look, "top", "hoodie"])
	# Bewegung in der Vorschau
	var walk: Button = null
	for b in avatar_editor._motion_bar.get_children():
		if (b as Button).text == "Winken":
			walk = b
	if walk:
		walk.pressed.emit()
	_check(avatar_editor.human.action == "winken", "Vorschau: Winken", f)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			var dir := a.get_slice("=", 1)
			DirAccess.make_dir_recursive_absolute(dir)
			await get_tree().create_timer(1.5).timeout
			get_viewport().get_texture().get_image().save_png(dir.path_join("charakter_editor.png"))
	# Speichern → Spielstand
	var hair := str(avatar_editor.look.hair)
	await avatar_editor.save()
	await _wait_until(func() -> bool: return str(CoreClient.state.get("avatar", {}).get("hair", "")) == hair, 8.0)
	_check(not avatar_editor.visible and str(CoreClient.state.get("avatar", {}).get("hair", "")) == hair and str(CoreClient.state.avatar.figure) == "w", "gespeichert im Spielstand (Frisur %s, Statur w)" % hair, f)
	# G12: Spielfigur trägt das gespeicherte Aussehen
	await _wait_until(func() -> bool: return player.human != null and str(player.human.look.get("hair", "")) == hair, 8.0)
	_check(player.human != null and str(player.human.look.get("hair", "")) == hair and str(player.human.look.get("figure", "")) == "w", "Spielfigur mit gespeichertem Aussehen (Frisur %s)" % (str(player.human.look.get("hair", "")) if player.human else "keine Figur"), f)
	player.input_override = Vector2(0, 1)
	player.use_override = true
	await get_tree().create_timer(0.6).timeout
	_check(player.human != null and player.human.current_clip.begins_with("Walk"), "Spielfigur läuft mit Animation (%s)" % (player.human.current_clip if player.human else "–"), f)
	player.use_override = false
	escape()
	await _frames(3)
	print("AVATARTEST %s (%d Fehler)" % ["OK" if f.is_empty() else "FEHLER", f.size()])
	get_tree().quit(0 if f.is_empty() else 1)


## G11: CPU-Profil je Teilsystem – an zwei Blickpunkten jedes Teilsystem einzeln anhalten und die CPU-Zeit je Bild
## (TIME_PROCESS) vergleichen. Ausgabe: PROFILE {Blick, Teilsystem, ms gespart}
func _cpu_avg(seconds: float) -> float:
	for i in 20:
		await get_tree().process_frame
	var t0 := Time.get_ticks_usec()
	var sum := 0.0
	var n := 0
	while Time.get_ticks_usec() - t0 < int(seconds * 1_000_000):
		await get_tree().process_frame
		sum += Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0 + Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0
		n += 1
	return sum / maxf(1.0, n)


func _gpu_avg(seconds: float) -> Vector2:
	var vp := get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp, true)
	for i in 15:
		await get_tree().process_frame
	var t0 := Time.get_ticks_usec()
	var g := 0.0
	var tris := 0.0
	var n := 0
	while Time.get_ticks_usec() - t0 < int(seconds * 1_000_000):
		await get_tree().process_frame
		g += RenderingServer.viewport_get_measured_render_time_gpu(vp)
		tris += Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)
		n += 1
	return Vector2(g / maxf(1.0, n), tris / maxf(1.0, n))


func _benchprofile() -> void:
	_testing = true
	var views := [
		{"name": "empfang", "pos": Vector3(7.5, 1.65, 1.2), "look": Vector3(3.0, 1.2, 4.0)},
		{"name": "strasse", "pos": Vector3(150.0, 1.65, -18.0), "look": Vector3(190.0, 2.0, -18.0)},
		{"name": "siedlung", "pos": Vector3(100.0, 1.7, 110.0), "look": Vector3(122.0, 3.0, 128.0)},
	]
	# Teilbereiche der Welt nach Namensanfang
	var groups := {}
	for n in builder.root.get_children():
		var nm := str(n.name)
		var key := nm
		for pre in ["Block_", "Kunde_", "Tuer_", "Hintergrund", "Laterne", "@"]:
			if nm.begins_with(pre):
				key = pre.trim_suffix("_") + "*"
		(groups.get_or_add(key, []) as Array).append(n)
	for n in get_children():
		if n is Node3D and n != player and not n.get_parent() == builder.root:
			(groups.get_or_add("Welt:" + str(n.name), []) as Array).append(n)
	var sun: DirectionalLight3D = get_tree().root.find_child("Sonne", true, false)
	for v in views:
		var yp := _look(v)
		player.set_view(v.pos, yp.x, yp.y)
		var base := await _gpu_avg(1.5)
		print("PROFILE %s" % JSON.stringify({"view": v.name, "system": "(gesamt)", "gpu": snappedf(base.x, 0.1), "tris_k": int(base.y / 1000)}))
		var rows: Array = []
		for key in groups:
			var nodes: Array = groups[key]
			var saved := Vector2.ZERO
			for r in 2:
				var on := await _gpu_avg(0.6)
				for n: Node in nodes:
					if n is Node3D:
						(n as Node3D).visible = false
				var off := await _gpu_avg(0.6)
				for n: Node in nodes:
					if n is Node3D:
						(n as Node3D).visible = true
				saved += on - off
			rows.append([saved.x / 2.0, key, saved.y / 2.0])
		if sun:
			var saved := Vector2.ZERO
			for r in 2:
				var on := await _gpu_avg(0.6)
				sun.shadow_enabled = false
				var off := await _gpu_avg(0.6)
				sun.shadow_enabled = true
				saved += on - off
			rows.append([saved.x / 2.0, "Sonnenschatten", saved.y / 2.0])
		rows.sort_custom(func(a: Array, b: Array) -> bool: return a[0] > b[0])
		for r in rows.slice(0, 14):
			print("PROFILE %s" % JSON.stringify({"view": v.name, "system": r[1], "gpu": snappedf(r[0], 0.1), "tris_k": int(r[2] / 1000)}))
	get_tree().quit(0)
