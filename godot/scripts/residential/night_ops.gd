class_name NightOps
extends Node3D
## Nachteinbrüche in Kundengebäude (G9e) – Port von buildNightOps (src/world/rooms/nightOps.ts); Regeln im Kern
## (src/systems/night: night, buildings, security, guards, loot):
##  - an jedem Kundengebäude neben der Tür „Gebäude erkunden“ (tagsüber) bzw. „Einbruch planen“ (nachts): was man
##    sieht und weiß, Nachtauftrag, Einstiegswege mit Chance und Lärm (core.nightPlan) → breakIn,
##  - Innenräume der vier Gebäudetypen aus dem Hauptspiel (DEV-Befehl `export-orte`: kundenorte.glb) weit südlich der
##    Stadt (z = −900, wie im Hauptspiel); nachts nur Notlicht,
##  - im Innenraum: Geräte als Beute an ihren Plätzen (E = einpacken), Bedienteil der Alarmanlage neben der Tür,
##    schwenkende Kameras (Sichtfeld sichtbar, wenn bekannt), Wache mit Taschenlampe auf ihrer Runde (gleiche Regeln
##    wie stepGuard), Verdachtsbalken; voll → reportDetection; C duckt; Beute macht langsamer,
##  - durch die Eingangstür hinaus → leaveBuilding; Festnahme → zurück zur Firma.

const DATA := "res://data/night.json"
const MODEL := "res://assets/models/kundenorte.glb"
const META := "res://data/kundenorte.json"
const OUT := {"n": Vector2(0, 1), "s": Vector2(0, -1), "e": Vector2(1, 0), "w": Vector2(-1, 0)}

var world: Node
var player: Player
var data: Dictionary
var meta: Dictionary
var ok := false
var sites_root: Node3D
var site_lights: Array[OmniLight3D] = []
var run_root: Node3D
var fronts: Array[InteractPoint] = []
var loot := {}                     ## Gerät → InteractPoint
var cams: Array = []               ## [{head, cone, meter, reported, index}]
var guard: Dictionary = {}         ## {sim, human}
var flash: SpotLight3D
var panel_ip: InteractPoint
var panel_led: MeshInstance3D
var crouch := false
var meter := 0.0
var elapsed := 0.0
var shown_run := ""
var leaving := false
var bag := {"speed": 1.0}
var noise_pulse := 0.0
var _last_noise := 0.0
var _arrests := -1
var _last_pos := Vector3.ZERO
var _dark := -1.0
var hud: PanelContainer
var _hud_title: Label
var _hud_alert: Label
var _hud_meter: ColorRect
var _hud_bag: Label
var _hud_help: Label
var mats := {}


func setup(w: Node, ui: CanvasLayer, body: StaticBody3D) -> void:
	name = "Nachteinbrueche"
	world = w
	player = w.player
	data = Vegetation._load_json(DATA)
	if data.is_empty():
		return
	_materials()
	run_root = Node3D.new()
	run_root.name = "Einbruch"
	add_child(run_root)
	flash = SpotLight3D.new()
	flash.light_color = Color("fff2d8")
	flash.spot_range = 14.0
	flash.spot_angle = 24.0
	flash.light_energy = 0.0
	flash.shadow_enabled = false
	add_child(flash)
	if ResourceLoader.exists(MODEL) and FileAccess.file_exists(META):
		meta = Vegetation._load_json(META)
		var scene := (load(MODEL) as PackedScene).instantiate()
		sites_root = scene.get_child(0) as Node3D
		scene.remove_child(sites_root)
		sites_root.name = "Kundengebaeude"
		# Böden liegen im Hauptspiel auf y = 0 – hier liegt dort der Weltboden: knapp darüber (kein Flimmern)
		sites_root.position.y = 0.012
		add_child(sites_root)
		scene.free()
		for l in meta.get("lights", []):
			var o := OmniLight3D.new()
			o.position = Vector3(l.x, l.y, l.z)
			o.light_color = Color(str(l.color))
			o.light_energy = float(l.intensity) * CompanyInterior.LIGHT_SCALE
			o.omni_range = float(l.distance)
			o.omni_attenuation = float(l.decay)
			o.set_meta("day", o.light_energy)
			add_child(o)
			site_lights.append(o)
		for k in meta.get("colliders", []):
			var cs := CollisionShape3D.new()
			var bs := BoxShape3D.new()
			bs.size = Vector3(maxf(0.05, float(k.maxX) - float(k.minX)), 2.8, maxf(0.05, float(k.maxZ) - float(k.minZ)))
			cs.shape = bs
			cs.position = Vector3((float(k.minX) + float(k.maxX)) / 2.0, 1.4, (float(k.minZ) + float(k.maxZ)) / 2.0)
			body.add_child(cs)
	_build_fronts(w.builder.city.plots)
	_build_hud(ui)
	ok = true


func _materials() -> void:
	var m := func(c: Color, rough: float, metal := 0.0, emit := Color(0, 0, 0), energy := 0.0) -> StandardMaterial3D:
		var x := StandardMaterial3D.new()
		x.albedo_color = c
		x.roughness = rough
		x.metallic = metal
		if energy > 0.0:
			x.emission_enabled = true
			x.emission = emit
			x.emission_energy_multiplier = energy
		return x
	mats.dark = m.call(Color("1d2026"), 0.5, 0.4)
	mats.silver = m.call(Color("b7bcc4"), 0.35, 0.8)
	mats.screen = m.call(Color("0c1118"), 0.2, 0.1, Color("0a1626"), 0.6)
	mats.rgb = m.call(Color("220033"), 0.5, 0.0, Color("a040ff"), 2.2)
	mats.card = m.call(Color("a47c4c"), 0.9)
	mats.white = m.call(Color("e8eaee"), 0.6)
	mats.led_red = m.call(Color("330000"), 0.5, 0.0, Color("ff2020"), 3.0)
	mats.led_green = m.call(Color("003300"), 0.5, 0.0, Color("20ff60"), 2.5)
	var cone := StandardMaterial3D.new()
	cone.albedo_color = Color(1.0, 0.23, 0.23, 0.02)
	cone.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cone.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	cone.cull_mode = BaseMaterial3D.CULL_DISABLED
	mats.cone = cone


func _box(w: float, h: float, d: float, mat: Material, x: float, y: float, z: float, parent: Node3D, ry := 0.0, rx := 0.0) -> MeshInstance3D:
	var bm := BoxMesh.new()
	bm.size = Vector3(w, h, d)
	var mi := MeshInstance3D.new()
	mi.mesh = bm
	mi.material_override = mat
	mi.position = Vector3(x, y, z)
	mi.rotation = Vector3(rx, ry, 0)
	parent.add_child(mi)
	return mi


## Modell je Beutetyp (Ursprung = Standfläche) – wie lootModel. Three.js blickt +Z nach vorn; gleiche Maße
func loot_model(type: String) -> Node3D:
	var g := Node3D.new()
	match type:
		"buero-laptop", "gaming-laptop":
			var body_mat: Material = mats.dark if type == "gaming-laptop" else mats.silver
			_box(0.34, 0.02, 0.24, body_mat, 0, 0.01, 0, g)
			_box(0.34, 0.22, 0.012, body_mat, 0, 0.12, -0.13, g, 0, -0.25)
			_box(0.31, 0.19, 0.002, mats.screen, 0, 0.12, -0.122, g, 0, -0.25)
			if type == "gaming-laptop":
				_box(0.3, 0.004, 0.01, mats.rgb, 0, 0.022, 0.1, g)
		"smartphone":
			_box(0.075, 0.01, 0.155, mats.dark, 0, 0.005, 0, g, 0.3)
			_box(0.068, 0.002, 0.145, mats.screen, 0, 0.011, 0, g, 0.3)
		"tablet":
			_box(0.25, 0.012, 0.18, mats.dark, 0, 0.006, 0, g, -0.2)
			_box(0.235, 0.002, 0.165, mats.screen, 0, 0.013, 0, g, -0.2)
		"monitor":
			_box(0.2, 0.015, 0.16, mats.dark, 0, 0.008, 0, g)
			_box(0.04, 0.22, 0.03, mats.dark, 0, 0.12, -0.03, g)
			_box(0.6, 0.36, 0.03, mats.dark, 0, 0.36, -0.02, g)
			_box(0.57, 0.33, 0.002, mats.screen, 0, 0.36, -0.004, g)
		"business-pc":
			_box(0.2, 0.42, 0.42, mats.dark, 0, 0.21, 0, g)
			_box(0.005, 0.02, 0.02, mats.led_green, 0.1, 0.38, 0.15, g)
		"gaming-pc":
			_box(0.23, 0.48, 0.46, mats.dark, 0, 0.24, 0, g)
			_box(0.005, 0.4, 0.38, mats.rgb, 0.116, 0.24, 0, g)
		"server":
			_box(0.5, 0.75, 0.7, mats.dark, 0, 0.375, 0, g)
			for i in 4:
				_box(0.44, 0.06, 0.005, mats.silver, 0, 0.12 + i * 0.16, 0.352, g)
			_box(0.02, 0.02, 0.005, mats.led_green, 0.2, 0.68, 0.355, g)
		_:
			_box(0.36, 0.2, 0.3, mats.card, 0, 0.1, 0, g)
	return g


# ------------------------------------------------------------------ Gebäudefronten in der Stadt
func _build_fronts(plots: Array) -> void:
	for plot in plots:
		var o: Vector2 = OUT.get(str(plot.building.front), Vector2(0, 1))
		var e: Dictionary = plot.entrance
		var side := Vector2(-o.y, o.x)
		var ip := InteractPoint.new()
		ip.position = Vector3(float(e.x) + o.x * 0.2 + side.x * 3.2, 1.2, float(e.z) + o.y * 0.2 + side.y * 3.2)
		ip.reach = 3.2
		var id := str(plot.customerId)
		var nm := str(plot.name)
		ip.prompt_cb = func() -> String: return "%s · Fenster und Zugänge – %s" % [nm, "Einbruch planen" if _is_night() else "Gebäude erkunden"]
		ip.act_cb = func() -> void: open_plan(id)
		ip.add_to_group("interactable")
		ip.set_meta("building", id)
		add_child(ip)
		fronts.append(ip)


func _is_night() -> bool:
	var m := int((CoreClient.state.get("time", {}) as Dictionary).get("minute", 720))
	return m >= 22 * 60 or m < 5 * 60


func _night() -> Dictionary:
	return CoreClient.state.get("night", {})


func open_plan(id: String) -> void:
	var r: Dictionary = await world.core_call("core.nightPlan", [id])
	if not r.get("ok", false):
		world.hud_toast(str(r.get("error", "")), "warning", "Gebäude")
		return
	var v: Dictionary = r.value
	if v.has("error"):
		world.hud_toast(str(v.error), "warning", "Gebäude")
		return
	var sections: Array = [{"heading": "Was du siehst und weißt" if v.night else "Beobachtung", "rows": v.rows}]
	if v.mission != null:
		sections.append({"heading": "Aktiver Nachtauftrag", "rows": [{"label": v.mission.client, "value": v.mission.text, "status": "warn"}]})
	if not (v.notes as Array).is_empty():
		sections.append({"heading": "Notizen aus Tagesaufträgen", "list": v.notes})
	if v.night and v.blocked != null:
		sections.append({"heading": "Nicht möglich", "rows": [{"label": "Hinweis", "value": str(v.blocked), "status": "error"}]})
	if not v.night:
		sections.append({"heading": "Physische Sicherheit", "text": "Offene oder gekippte Fenster, nur zugezogene Türen und vergessene Alarmanlagen sind die häufigsten Schwachstellen. In der IT gehört physische Sicherheit (Zutritt, Kameras, Serverraum) zum Grundschutz."})
	var actions: Array = []
	for o in v.options:
		var opt: Dictionary = o
		actions.append({"label": "%s · %d %% · Lärm %s" % [o.label, roundi(float(o.chance) * 100.0), "hoch" if float(o.noise) >= 0.6 else ("mittel" if float(o.noise) >= 0.3 else "gering")], "primary": o.method == "code", "run": func() -> void: break_in(id, opt)})
	world.break_in.panel.open(str(v.title), str(v.subtitle), sections, actions)


func break_in(id: String, o: Dictionary) -> void:
	var args: Array = [id, o.method]
	if o.get("window") != null:
		args.append(o.window)
	var r: Dictionary = await world.core_call("night/night.breakIn", args)
	var v: Dictionary = r.get("value", {}) if r.get("value") is Dictionary else {}
	if not r.get("ok", false) or not v.get("ok", false):
		world.hud_toast(str(v.get("text", r.get("error", ""))), "warning", "Fehlgeschlagen")
		return
	world.hud_toast(str(v.text), "info", "Einbruch")
	var tpl := str((data.sites as Dictionary).get(id, {}).get("template", "buero"))
	var L: Dictionary = data.layouts[tpl]
	var org: Dictionary = data.origins[tpl]
	if o.method == "fenster" and o.get("window") != null:
		player.place(float(org.x) + float(L.windows[int(o.window)]), float(org.z) + 0.9, PI)
	else:
		player.place(float(org.x) + float(L.door), float(org.z) + 1.4, PI)


# ------------------------------------------------------------------ Innenraum während eines Einbruchs
func clear_run() -> void:
	for c in run_root.get_children():
		c.queue_free()
	loot.clear()
	cams.clear()
	if not guard.is_empty():
		(guard.human as Node).queue_free()
	guard = {}
	panel_ip = null
	flash.light_energy = 0.0
	shown_run = ""
	set_crouch(false)
	player.speed_factor = 1.0


func set_crouch(on: bool) -> void:
	crouch = on
	player.eye_offset = -0.62 if on else 0.0


func _build_run(run: Dictionary) -> void:
	clear_run()
	var b: Dictionary = _night().buildings[run.buildingId]
	var tpl := str(b.kind)
	var L: Dictionary = data.layouts[tpl]
	var o: Dictionary = data.origins[tpl]
	shown_run = "%s:%s" % [run.buildingId, run.started]
	for d in b.equipment:
		if not d.taken:
			_add_loot(d, o, L)
	# Bedienteil der Alarmanlage
	var pn := Node3D.new()
	_box(0.22, 0.3, 0.05, mats.white, 0, 0, 0, pn)
	_box(0.16, 0.06, 0.006, mats.screen, 0, 0.07, 0.027, pn)
	panel_led = _box(0.02, 0.02, 0.006, mats.led_red, 0.07, -0.1, 0.027, pn)
	pn.position = Vector3(float(o.x) + float(L.panel.x), 1.45, float(o.z) + float(L.panel.z) + 0.04)
	run_root.add_child(pn)
	panel_ip = InteractPoint.new()
	panel_ip.position = pn.position
	panel_ip.reach = 2.2
	panel_ip.prompt_cb = func() -> String:
		var r: Variant = _night().get("run")
		if not (r is Dictionary):
			return "–"
		if r.alarm == "ausgeloest":
			return "Bedienteil der Alarmanlage – ALARM, zu spät"
		if r.alarm == "aus":
			return "Bedienteil der Alarmanlage – Anlage ist aus"
		var known: bool = ((_night().buildings[r.buildingId] as Dictionary).intel as Dictionary).get("alarmCode", false)
		return "Bedienteil der Alarmanlage – %s" % ("Code eingeben" if known else "Überbrücken (Risiko)")
	panel_ip.act_cb = func() -> void:
		var rr: Dictionary = await world.core_call("night/night.disarmAlarm", [])
		var vv: Dictionary = rr.get("value", {}) if rr.get("value") is Dictionary else {}
		world.hud_toast(str(vv.get("text", "")), "success" if vv.get("ok", false) else "error", "Alarmanlage")
	panel_ip.add_to_group("interactable")
	run_root.add_child(panel_ip)
	# Kameras (aktive aus der Grundrissvorlage)
	var det: Dictionary = data.detection
	for i in mini(int(b.cameras), (L.cameras as Array).size()):
		var c: Dictionary = L.cameras[i]
		var head := Node3D.new()
		head.position = Vector3(float(o.x) + float(c.x), 2.72, float(o.z) + float(c.z))
		var tilt := Node3D.new()
		tilt.rotation.x = 0.35
		head.add_child(tilt)
		_box(0.1, 0.08, 0.2, mats.white, 0, 0, 0.06, tilt)
		_box(0.05, 0.05, 0.01, mats.dark, 0, -0.03, 0.165, tilt)
		_box(0.015, 0.015, 0.005, mats.led_red, 0.03, 0.02, 0.165, tilt)
		run_root.add_child(head)
		var cone: MeshInstance3D = null
		if (b.intel as Dictionary).get("cameras", false):
			cone = MeshInstance3D.new()
			cone.mesh = _cone_mesh(deg_to_rad(float(det.camFov)), float(det.camRange))
			cone.material_override = mats.cone
			cone.position = Vector3(float(o.x) + float(c.x), 0.03, float(o.z) + float(c.z))
			cone.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			run_root.add_child(cone)
		cams.append({"head": head, "cone": cone, "meter": 0.0, "reported": false, "index": i})
	# Wache
	var g: Variant = b.get("guard")
	if g is Dictionary and _guard_activity(g) != "frei":
		var seed := OfficePeople.hash_string(str(g.name) + str(run.buildingId))
		var look: Dictionary = Human.people_data().crowd.walkers[seed % 20].look.duplicate()
		look.merge({"top": "uniform", "topColor": "#2c3138", "top2": "#d4a72c", "headwear": "cap", "headwearColor": "#2c3138", "glasses": "keine", "bottomColor": "#22262c"}, true)
		var h := Human.create(look, seed)
		run_root.add_child(h)
		var minute := int((CoreClient.state.get("time", {}) as Dictionary).get("minute", 0))
		guard = {"sim": GuardSim.create(L, int(floor(minute / 7.0)) % (L.patrol as Array).size()), "human": h}


func _cone_mesh(fov: float, range_: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in 20:
		var a0 := -fov / 2.0 + fov * k / 20.0
		var a1 := -fov / 2.0 + fov * (k + 1) / 20.0
		st.add_vertex(Vector3.ZERO)
		st.add_vertex(Vector3(cos(a1) * range_, 0, sin(a1) * range_))
		st.add_vertex(Vector3(cos(a0) * range_, 0, sin(a0) * range_))
	return st.commit()


func _add_loot(d: Dictionary, o: Dictionary, L: Dictionary) -> void:
	var spots: Array = L.spots
	if int(d.spot) >= spots.size():
		return
	var sp: Dictionary = spots[int(d.spot)]
	var g := loot_model(str(d.lootType))
	var ip := InteractPoint.new()
	ip.position = Vector3(float(o.x) + float(sp.x), float(sp.y), float(o.z) + float(sp.z))
	ip.rotation.y = deg_to_rad(float(OfficePeople.hash_string(str(d.id)) % 60 - 30)) * (0.4 if sp.get("kind", "") == "tisch" else 1.0)
	ip.add_child(g)
	ip.reach = 2.1
	var did := str(d.id)
	var label := str((data.loot as Dictionary).get(str(d.lootType), {}).get("label", d.lootType))
	ip.prompt_cb = func() -> String: return "%s – einpacken (%s, %s kg, %s Pl.)" % [d.name, label, str(d.weight).replace(".", ","), str(d.size)]
	ip.act_cb = func() -> void:
		var rr: Dictionary = await world.core_call("night/night.takeLoot", [did])
		var vv: Dictionary = rr.get("value", {}) if rr.get("value") is Dictionary else {}
		if vv.get("ok", false):
			noise_pulse = maxf(noise_pulse, 0.5 if float(d.weight) > 6.0 else 0.15)
			world.hud_toast(str(vv.text), "info", "Eingepackt")
			_refresh_bag()
		else:
			world.hud_toast(str(vv.get("text", rr.get("error", ""))), "warning", "Tasche")
	ip.add_to_group("interactable")
	run_root.add_child(ip)
	loot[did] = ip


func _guard_activity(g: Dictionary) -> String:
	var minute := int((CoreClient.state.get("time", {}) as Dictionary).get("minute", 0))
	var s := int(g.shiftStart)
	var e := int(g.shiftEnd)
	var on := (minute >= s and minute < e) if s <= e else (minute >= s or minute < e)
	if not on or not g.get("onDuty", false):
		return "frei"
	return "pause" if minute % 60 < 8 else "dienst"


func _refresh_bag() -> void:
	var r: Dictionary = await world.core_call("core.nightBag", [])
	if r.get("ok", false) and r.value is Dictionary:
		bag = r.value


## Kamera: Blickrichtung (Grad, atan2(dz, dx)) und Erkennungsstärke – wie cameraDir/cameraStrength
func camera_dir(c: Dictionary, t: float, index: int) -> float:
	var det: Dictionary = data.detection
	return float(c.dir) + float(det.camSweep) * sin(TAU * t / float(det.camPeriod) + index * 1.7)


static func cone_strength(ox: float, oz: float, dir_deg: float, fov_deg: float, range_: float, px: float, pz: float) -> float:
	var dx := px - ox
	var dz := pz - oz
	var dist := sqrt(dx * dx + dz * dz)
	if dist > range_ or dist < 1e-6:
		return 1.0 if dist < 1e-6 else 0.0
	var ang := absf(wrapf(atan2(dz, dx) - deg_to_rad(dir_deg), -PI, PI))
	var half := deg_to_rad(fov_deg / 2.0)
	if ang > half:
		return 0.0
	return clampf((0.35 + 0.65 * (1.0 - dist / range_)) * (1.0 - 0.4 * (ang / half)), 0.0, 1.0)


# ------------------------------------------------------------------ je Bild
func _process(dt: float) -> void:
	if not ok:
		return
	elapsed += dt
	var night := _night()
	var p := player.global_position
	# Innenräume nachts nur Notlicht
	var want := 0.12 if _is_night() else 1.0
	if want != _dark:
		_dark = want
		for l in site_lights:
			l.light_energy = float(l.get_meta("day")) * want
	# Festnahme während eines Einbruchs → zurück zur Firma
	var arrests := int((night.get("wanted", {}) as Dictionary).get("arrests", 0))
	if _arrests >= 0 and arrests != _arrests and shown_run != "":
		clear_run()
		leaving = false
		world._respawn()
	_arrests = arrests
	var run: Variant = night.get("run")
	_update_hud(run)
	if not (run is Dictionary):
		if shown_run != "":
			clear_run()
		leaving = false
		return
	if shown_run != "%s:%s" % [run.buildingId, run.started]:
		_build_run(run)
		_refresh_bag()
	var b: Dictionary = night.buildings[run.buildingId]
	var tpl := str(b.kind)
	var L: Dictionary = data.layouts[tpl]
	var o: Dictionary = data.origins[tpl]
	var lx := p.x - float(o.x)
	var lz := p.z - float(o.z)
	for id in loot.keys():
		for d in b.equipment:
			if str(d.id) == id and d.taken:
				(loot[id] as Node).queue_free()
				loot.erase(id)
	for d in b.equipment:
		if not d.taken and not loot.has(str(d.id)):
			_add_loot(d, o, L)
	# Gebäude verlassen?
	var inside := lx > -0.6 and lx < float(L.w) + 0.6 and lz > -0.4 and lz < float(L.d) + 0.6
	if not inside and not leaving:
		leaving = true
		var rr: Dictionary = await world.core_call("night/night.leaveBuilding", [])
		var vv: Dictionary = rr.get("value", {}) if rr.get("value") is Dictionary else {}
		world.hud_toast(str(vv.get("text", "")), "success", "Gebäude verlassen")
		return
	player.speed_factor = float(bag.get("speed", 1.0)) * (0.5 if crouch else 1.0)
	var speed := Vector2(p.x - _last_pos.x, p.z - _last_pos.z).length() / maxf(dt, 1e-4)
	_last_pos = p
	var noise_v := float(run.get("noise", 0.0))
	if noise_v > _last_noise + 0.05:
		noise_pulse = maxf(noise_pulse, noise_v - _last_noise)
	_last_noise = noise_v
	var step_noise := 0.0 if crouch else (0.7 if speed > 4.0 else (0.08 if speed > 0.5 else 0.0))
	var noise := maxf(step_noise, noise_pulse)
	noise_pulse = maxf(0.0, noise_pulse - dt)
	meter = 0.0
	var det: Dictionary = data.detection
	for c in cams:
		var cam: Dictionary = L.cameras[int(c.index)]
		var dir := camera_dir(cam, elapsed, int(c.index))
		(c.head as Node3D).rotation.y = PI / 2.0 - deg_to_rad(dir)
		if c.cone != null:
			(c.cone as Node3D).rotation.y = -deg_to_rad(dir)
		var str_ := cone_strength(float(cam.x), float(cam.z), dir, float(det.camFov), float(det.camRange) * (0.8 if crouch else 1.0), lx, lz)
		if str_ > 0.0:
			c.meter = minf(1.0, float(c.meter) + str_ * dt / float(det.fillSeconds))
		else:
			c.meter = maxf(0.0, float(c.meter) - float(det.decay) * dt)
		if float(c.meter) >= 1.0 and not c.reported:
			c.reported = true
			_report("kamera")
		if not c.reported:
			meter = maxf(meter, float(c.meter))
	if not guard.is_empty() and b.get("guard") is Dictionary:
		var act := _guard_activity(b.guard)
		var sim: GuardSim = guard.sim
		var res := sim.step(L, minf(dt, 0.1), {"x": lx, "z": lz, "crouch": crouch, "noise": noise}, float(b.guard.vigilance), act, det, data.guardSpeed)
		var h: Human = guard.human
		h.visible = act != "frei"
		h.position = Vector3(float(o.x) + sim.x, 0, float(o.z) + sim.z)
		# Mensch blickt nach −Z: Blickrichtung (cos dir, sin dir)
		h.rotation.y = -PI / 2.0 - deg_to_rad(sim.dir)
		var moving := sim.wait <= 0.0 and sim.mode != "pause"
		h.speed = 3.1 if sim.mode == "verfolgung" else 1.2
		h.set_motion(("rennen" if sim.mode == "verfolgung" else "gehen") if moving else "stehen", "umschauen" if sim.mode == "verdacht" or sim.wait > 0.0 else "")
		h.expression = "wuetend" if sim.mode == "verfolgung" else ("ueberrascht" if sim.mode == "verdacht" else "neutral")
		h.update(dt)
		var rad := deg_to_rad(sim.dir)
		flash.light_energy = 0.0 if act == "frei" else 6.0
		flash.global_position = Vector3(float(o.x) + sim.x + cos(rad) * 0.3, 1.35, float(o.z) + sim.z + sin(rad) * 0.3)
		flash.look_at(Vector3(float(o.x) + sim.x + cos(rad) * 5.0, 0.2, float(o.z) + sim.z + sin(rad) * 5.0))
		meter = maxf(meter, sim.suspicion)
		if res.spotted:
			_report("wache")
		if res.caught:
			_report("gestellt")
	if panel_led:
		panel_led.visible = false if run.alarm == "aus" else (int(elapsed * 4.0) % 2 == 0 if run.get("alarmDeadline") != null else true)


func _report(source: String) -> void:
	var rr: Dictionary = await world.core_call("night/night.reportDetection", [source])
	var vv: Dictionary = rr.get("value", {}) if rr.get("value") is Dictionary else {}
	if vv.get("ok", false):
		world.hud_toast(str(vv.text), "error", "Entdeckt")


func _unhandled_input(event: InputEvent) -> void:
	if shown_run != "" and event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_C:
		set_crouch(not crouch)


# ------------------------------------------------------------------ Anzeige
func _build_hud(ui: CanvasLayer) -> void:
	hud = PanelContainer.new()
	hud.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 12.0))
	hud.grow_horizontal = Control.GROW_DIRECTION_BOTH
	hud.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	hud.position.y = 16
	hud.custom_minimum_size = Vector2(420, 0)
	hud.visible = false
	ui.add_child(hud)
	var v := VBoxContainer.new()
	hud.add_child(v)
	_hud_title = UiStyle.label("", 15)
	v.add_child(_hud_title)
	_hud_alert = UiStyle.label("", 14, UiStyle.ERR)
	_hud_alert.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(_hud_alert)
	var row := HBoxContainer.new()
	row.add_child(UiStyle.label("Sicht", 12, UiStyle.MUTED))
	var track := ColorRect.new()
	track.color = Color(1, 1, 1, 0.08)
	track.custom_minimum_size = Vector2(300, 8)
	track.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(track)
	_hud_meter = ColorRect.new()
	_hud_meter.set_anchors_preset(Control.PRESET_FULL_RECT)
	_hud_meter.anchor_right = 0.0
	track.add_child(_hud_meter)
	v.add_child(row)
	_hud_bag = UiStyle.label("", 14)
	v.add_child(_hud_bag)
	_hud_help = UiStyle.label("", 12, UiStyle.MUTED)
	v.add_child(_hud_help)


func _update_hud(run: Variant) -> void:
	if not (run is Dictionary):
		hud.visible = false
		return
	hud.visible = true
	var b: Dictionary = _night().buildings.get(run.buildingId, {})
	var t: Dictionary = CoreClient.state.get("time", {})
	var now := (int(t.get("day", 1)) - 1) * 1440 + int(t.get("minute", 0))
	_hud_title.text = "EINBRUCH · %s %s" % [b.get("name", ""), bag.get("stars", "")]
	var alert := ""
	if run.get("alarmDeadline") != null:
		alert = "Alarmanlage piept – noch %d s bis zum Alarm (Bedienteil neben der Tür)" % maxi(0, int(run.alarmDeadline) - now)
	if run.get("policeAt") != null:
		alert = "Polizei in ~%d s – raus durch die Eingangstür!" % maxi(0, int(run.policeAt) - now)
	elif run.get("alarm") == "ausgeloest":
		alert = "ALARM"
	_hud_alert.text = alert
	_hud_alert.visible = alert != ""
	_hud_meter.anchor_right = clampf(meter, 0.0, 1.0)
	_hud_meter.color = UiStyle.ERR if meter > 0.7 else (UiStyle.WARN if meter > 0.35 else UiStyle.OK)
	_hud_bag.text = "Tasche: %s/%s Pl. · %s/%s kg · ≈ %s" % [bag.get("slots", 0), bag.get("capSlots", 0), str(bag.get("weight", 0)).replace(".", ","), bag.get("capWeight", 0), CoreClient.format_money(float(bag.get("value", 0)))]
	_hud_help.text = ("geduckt · " if crouch else "") + "C ducken · E einpacken · Shift rennen ist laut"
