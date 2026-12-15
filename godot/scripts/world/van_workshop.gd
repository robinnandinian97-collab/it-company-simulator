class_name VanWorkshop
extends Node3D
## Mobile IT-Werkstatt im Transporter (Phase 9): begehbarer Laderaum mit Arbeitsbank, Regalen, Schubladen,
## Werkzeugwand, Laptop-Ablage, PC-Komponenten, Kabeln und Zubehör.
##
## Der Laderaum ist ein eigener, abgeschlossener Raum weit außerhalb der Stadt (ORIGIN). Betreten über die Hecktür
## eines geparkten Transporters (VanDoor), verlassen über die Hecktür – die Figur steht dann hinter dem Fahrzeug.
## Ein Laderaum für alle Werkstattfahrzeuge: beim Betreten wird er mit Ladung (Kern: vehicleCargo) und Ausbau des
## jeweiligen Fahrzeugs bestückt.
##
## Lokale Maße: Länge X 0 (Trennwand Fahrerhaus) … LEN (Hecktüren), Breite Z −W/2 … +W/2, Höhe H.
## Arbeitsbank an der linken Wand (−Z), Regale an der rechten Wand (+Z).

const ORIGIN := Vector3(-1500, 0, -1500)
const LEN := 3.6
const W := 1.8
const H := 2.0
const BENCH_Y := 0.88

var vehicle_id := ""
var vtype := ""
var vehicle_name := ""
var bench: Node3D          ## Interaktion Arbeitsbank (world_main entscheidet über Ablegen/Reparieren)
var exit_door: Node3D      ## Interaktion Hecktür (verlassen)
var drawers: Array[Node3D] = []
var bins_root: Node3D
var tools_root: Node3D
var extras_root: Node3D
var device_root: Node3D
var cargo_items: Array = []
var world: Node
var _mats := {}


func _init() -> void:
	name = "MobileWerkstatt"
	position = ORIGIN


func _ready() -> void:
	_build()


## ---------------------------------------------------------------- Hilfen
func mat(key: String, color: Color, rough := 0.7, metal := 0.0, emit := 0.0) -> StandardMaterial3D:
	if _mats.has(key):
		return _mats[key]
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = rough
	m.metallic = metal
	if emit > 0.0:
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = emit
	_mats[key] = m
	return m


func box(size: Vector3, pos: Vector3, m: Material, parent: Node3D = self) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = m
	mi.position = pos
	parent.add_child(mi)
	return mi


func cyl(r: float, h: float, pos: Vector3, m: Material, parent: Node3D = self, rot := Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = r
	cm.bottom_radius = r
	cm.height = h
	cm.radial_segments = 16
	mi.mesh = cm
	mi.material_override = m
	mi.position = pos
	mi.rotation = rot
	parent.add_child(mi)
	return mi


func solid(size: Vector3, pos: Vector3) -> void:
	var body := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	body.position = pos
	body.add_child(cs)
	add_child(body)


func label(text: String, pos: Vector3, rot_y: float, size := 18, color := Color("1d2836"), parent: Node3D = self) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font_size = size
	l.pixel_size = 0.0022
	l.modulate = color
	l.outline_size = 0
	l.position = pos
	l.rotation.y = rot_y
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.width = 260
	parent.add_child(l)
	return l


func _interactable(nm: String, pos: Vector3, prompt_cb: Callable, act_cb: Callable, reach := 1.6) -> Node3D:
	var n := InteractPoint.new()
	n.name = nm
	n.position = pos
	n.prompt_cb = prompt_cb
	n.act_cb = act_cb
	n.reach = reach
	add_child(n)
	n.add_to_group("interactable")
	return n


## ---------------------------------------------------------------- Aufbau
func _build() -> void:
	var panel := mat("panel", Color("e9ecef"), 0.6)
	var floor_m := mat("floor", Color("3b3f45"), 0.9)
	var metal := mat("metal", Color("9aa3ad"), 0.35, 0.8)
	var dark := mat("dark", Color("24282e"), 0.6, 0.3)
	var wood := mat("wood", Color("b28a5c"), 0.6)
	var esd := mat("esd", Color("3d6b8a"), 0.9)
	# Hülle: Boden (Riffelblech-Optik), Wände mit Verkleidung, Decke, Trennwand zum Fahrerhaus
	box(Vector3(LEN, 0.06, W), Vector3(LEN / 2.0, -0.03, 0), floor_m)
	for i in 12:
		box(Vector3(LEN, 0.004, 0.02), Vector3(LEN / 2.0, 0.002, -W / 2.0 + 0.08 + i * 0.14), mat("rib", Color("4a4f56"), 0.5, 0.6))
	box(Vector3(LEN, H, 0.05), Vector3(LEN / 2.0, H / 2.0, -W / 2.0 - 0.025), panel)
	box(Vector3(LEN, H, 0.05), Vector3(LEN / 2.0, H / 2.0, W / 2.0 + 0.025), panel)
	box(Vector3(LEN, 0.05, W + 0.1), Vector3(LEN / 2.0, H + 0.025, 0), panel)
	box(Vector3(0.05, H, W), Vector3(-0.025, H / 2.0, 0), mat("bulkhead", Color("cfd5db"), 0.5, 0.2))
	# Zurrschienen an den Wänden
	for side in [-1.0, 1.0]:
		box(Vector3(LEN, 0.03, 0.02), Vector3(LEN / 2.0, 0.35, side * (W / 2.0 - 0.01)), metal)
	solid(Vector3(LEN, 0.1, W), Vector3(LEN / 2.0, -0.05, 0))
	solid(Vector3(LEN, H, 0.1), Vector3(LEN / 2.0, H / 2.0, -W / 2.0 - 0.05))
	solid(Vector3(LEN, H, 0.1), Vector3(LEN / 2.0, H / 2.0, W / 2.0 + 0.05))
	solid(Vector3(0.1, H, W), Vector3(-0.05, H / 2.0, 0))
	solid(Vector3(LEN, 0.1, W), Vector3(LEN / 2.0, H + 0.05, 0))
	# Decke: LED-Leisten und Licht
	for z in [-0.45, 0.45]:
		box(Vector3(LEN - 0.4, 0.02, 0.06), Vector3(LEN / 2.0, H - 0.015, z), mat("led", Color("fff6e6"), 0.3, 0.0, 2.5))
	var light := OmniLight3D.new()
	light.position = Vector3(LEN / 2.0, H - 0.25, 0)
	light.omni_range = 4.5
	light.light_energy = 1.6
	light.light_color = Color("fff3e0")
	add_child(light)
	var bench_light := OmniLight3D.new()
	bench_light.position = Vector3(1.4, 1.5, -0.5)
	bench_light.omni_range = 1.8
	bench_light.light_energy = 0.9
	bench_light.light_color = Color("ffe2b0")
	add_child(bench_light)

	# Hecktüren (geöffnet) mit Blick nach draußen
	for side in [-1.0, 1.0]:
		var leaf := box(Vector3(0.05, H - 0.1, W / 2.0), Vector3(LEN + 0.45, H / 2.0, side * (W / 2.0 + 0.45)), panel)
		leaf.rotation.y = side * 0.0
	var sky := box(Vector3(0.05, 3.0, 6.0), Vector3(LEN + 2.5, 1.2, 0), mat("sky", Color("b9cde0"), 1.0, 0.0, 0.8))
	sky.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	box(Vector3(2.6, 0.02, 6.0), Vector3(LEN + 1.3, -0.25, 0), mat("asphalt", Color("4a4d52"), 0.95))
	solid(Vector3(0.1, H, W), Vector3(LEN + 0.35, H / 2.0, 0))  # unsichtbare Grenze an der Ladekante
	box(Vector3(0.12, 0.08, W), Vector3(LEN - 0.04, 0.04, 0), metal)  # Ladekante
	exit_door = _interactable("Hecktuer", Vector3(LEN - 0.15, 1.0, 0), func() -> String: return "Laderaum verlassen (Hecktür)", func() -> void: world.exit_workshop(), 1.4)

	# ---------- Arbeitsbank (linke Wand) mit Schubladen
	var bz := -W / 2.0 + 0.32
	box(Vector3(2.3, 0.04, 0.62), Vector3(1.45, BENCH_Y, bz), wood)
	box(Vector3(2.1, 0.004, 0.5), Vector3(1.45, BENCH_Y + 0.022, bz + 0.03), esd)
	box(Vector3(2.3, BENCH_Y - 0.02, 0.04), Vector3(1.45, (BENCH_Y - 0.02) / 2.0, -W / 2.0 + 0.04), dark)
	for x in [0.32, 2.58]:
		box(Vector3(0.04, BENCH_Y, 0.6), Vector3(x, BENCH_Y / 2.0, bz), dark)
	solid(Vector3(2.3, BENCH_Y, 0.62), Vector3(1.45, BENCH_Y / 2.0, bz))
	# Schraubstock, Lötstation, Lupenleuchte
	box(Vector3(0.16, 0.1, 0.12), Vector3(0.5, BENCH_Y + 0.07, bz - 0.12), mat("vise", Color("2d5ea8"), 0.4, 0.5))
	box(Vector3(0.18, 0.1, 0.14), Vector3(2.3, BENCH_Y + 0.07, bz - 0.14), mat("solder", Color("b3261e"), 0.5))
	cyl(0.012, 0.6, Vector3(2.45, BENCH_Y + 0.32, bz - 0.2), metal)
	cyl(0.09, 0.03, Vector3(2.25, BENCH_Y + 0.6, bz - 0.05), mat("lamp_head", Color("f2f2f2"), 0.4))
	cyl(0.075, 0.005, Vector3(2.25, BENCH_Y + 0.584, bz - 0.05), mat("lamp_glow", Color("fff1cf"), 0.3, 0.0, 2.0))
	# Schubladen unter der Bank (öffnen mit E)
	for i in 3:
		var d := Node3D.new()
		d.name = "Schublade%d" % (i + 1)
		d.position = Vector3(0.75 + i * 0.68, BENCH_Y - 0.13, bz + 0.29)
		add_child(d)
		box(Vector3(0.62, 0.2, 0.04), Vector3(0, 0, 0), mat("drawer", Color("5b6672"), 0.5, 0.4), d)
		box(Vector3(0.58, 0.18, 0.5), Vector3(0, 0, -0.27), mat("drawer_in", Color("3a424b"), 0.7), d)
		box(Vector3(0.2, 0.025, 0.03), Vector3(0, 0.03, 0.03), metal, d)
		var contents := Node3D.new()
		contents.name = "Inhalt"
		d.add_child(contents)
		_fill_drawer(contents, i)
		d.set_meta("open", false)
		drawers.append(d)
		var idx := i
		_interactable("SchubladeGriff%d" % (i + 1), d.position + Vector3(0, 0.03, 0.05), func() -> String: return ("Schublade schließen" if drawers[idx].get_meta("open") else "Schublade öffnen (%s)" % ["Schrauben & Kleinteile", "Kabel & Adapter", "Wärmeleitpaste & Reinigung"][idx]), func() -> void: toggle_drawer(idx), 1.3)

	# Werkzeugwand über der Bank
	box(Vector3(2.0, 0.7, 0.02), Vector3(1.4, 1.45, -W / 2.0 + 0.012), mat("peg", Color("cbb894"), 0.8))
	tools_root = Node3D.new()
	add_child(tools_root)
	# Laptop-Ablage (klappbar) an der Trennwand
	box(Vector3(0.36, 0.025, 0.3), Vector3(0.2, 1.05, bz + 0.05), dark)
	box(Vector3(0.02, 0.2, 0.02), Vector3(0.2, 0.95, bz + 0.18), metal)
	extras_root = Node3D.new()
	add_child(extras_root)
	device_root = Node3D.new()
	device_root.position = Vector3(1.45, BENCH_Y + 0.025, bz + 0.05)
	add_child(device_root)
	# Bedienpunkt an der Vorderkante auf Griffhöhe (näher als die Schubladengriffe darunter)
	bench = _interactable("Arbeitsbank", Vector3(1.45, BENCH_Y + 0.12, bz + 0.33), func() -> String: return world.bench_prompt(), func() -> void: world.bench_interact(), 1.8)

	# ---------- Regale (rechte Wand) mit Fächern für die Ladung
	var sz := W / 2.0 - 0.22
	for x in [0.35, 1.7, 3.05]:
		box(Vector3(0.03, 1.8, 0.42), Vector3(x, 0.9, sz), metal)
	for y in [0.42, 0.92, 1.42, 1.85]:
		box(Vector3(2.75, 0.025, 0.42), Vector3(1.7, y, sz), metal)
		box(Vector3(2.75, 0.06, 0.02), Vector3(1.7, y + 0.03, sz - 0.2), mat("lip", Color("f2b134"), 0.5))
	solid(Vector3(2.75, 1.8, 0.42), Vector3(1.7, 0.9, sz))
	bins_root = Node3D.new()
	add_child(bins_root)
	# Kabeltrommeln und Netzwerkkabel am Regalende
	for i in 3:
		cyl(0.13, 0.08, Vector3(3.3, 0.55 + i * 0.32, sz + 0.05), [mat("cab_b", Color("2f7de1")), mat("cab_y", Color("e5c23a")), mat("cab_g", Color("3fae5a"))][i], self, Vector3(PI / 2.0, 0, 0))
	# PC-Komponenten (Kartons) am Boden vor der Trennwand
	for i in 3:
		box(Vector3(0.34, 0.12 + i * 0.03, 0.28), Vector3(0.25, 0.07 + i * 0.13, sz - 0.02), mat("carton", Color("a77b4f"), 0.9))


func _fill_drawer(root: Node3D, i: int) -> void:
	var colors := [Color("c0c4c8"), Color("2b2b2b"), Color("e8e3d8")]
	for k in 6:
		box(Vector3(0.08, 0.04, 0.08), Vector3(-0.22 + (k % 3) * 0.11, -0.06, -0.12 - (k / 3) * 0.14), mat("small%d" % i, colors[i], 0.6, 0.3 if i == 0 else 0.0), root)
	var text: String = ["Schrauben M3/M2.5, Abstandshalter, Jumper", "USB-, HDMI-, SATA-Kabel, Adapter", "Wärmeleitpaste, Isopropanol, Pinsel"][i]
	var l := label(text, Vector3(0, -0.02, -0.4), 0.0, 14, Color("e6edf5"), root)
	l.rotation.x = -PI / 2.0
	l.width = 220


func toggle_drawer(i: int) -> void:
	var d := drawers[i]
	d.set_meta("open", not d.get_meta("open"))
	Sfx.play("drawer", 0.6)


func is_drawer_open(i: int) -> bool:
	return bool(drawers[i].get_meta("open"))


func _process(delta: float) -> void:
	for d in drawers:
		var target := 0.42 if d.get_meta("open") else 0.0
		var base := -W / 2.0 + 0.32 + 0.29
		d.position.z = move_toward(d.position.z, base + target, delta * 1.2)


## ---------------------------------------------------------------- Bestückung je Fahrzeug
## Fahrzeug, Ladung (Kern: vehicleCargo) und Ausbau übernehmen
func load_vehicle(id: String, type: String, display_name: String, items: Array) -> void:
	vehicle_id = id
	vtype = type
	vehicle_name = display_name
	set_cargo(items)
	for c in extras_root.get_children():
		c.queue_free()
	if type == "it-transporter":
		# Werkstattausbau: zweiter Monitor, Messgerät, Netzwerkschrank
		box(Vector3(0.5, 0.3, 0.03), Vector3(1.0, 1.32, -W / 2.0 + 0.06), mat("mon", Color("10233f"), 0.2, 0.0, 0.6), extras_root)
		box(Vector3(0.22, 0.14, 0.18), Vector3(1.9, BENCH_Y + 0.09, -W / 2.0 + 0.2), mat("scope", Color("e0b326"), 0.5), extras_root)
		box(Vector3(0.5, 0.6, 0.35), Vector3(3.2, 0.3, -W / 2.0 + 0.2), mat("rackmini", Color("1a1d22"), 0.5, 0.5), extras_root)
		label("Werkstattausbau", Vector3(0.02, 1.75, 0), PI / 2.0, 26, Color("1f5fa8"), extras_root)
	else:
		label("Transporter · Regalsystem", Vector3(0.02, 1.75, 0), PI / 2.0, 22, Color("1f5fa8"), extras_root)


func set_cargo(items: Array) -> void:
	cargo_items = items
	for c in bins_root.get_children():
		c.queue_free()
	for c in tools_root.get_children():
		c.queue_free()
	var sz := W / 2.0 - 0.22
	var slot := 0
	for it in items:
		if bool(it.get("tool", false)):
			_tool(str(it.id))
			continue
		if slot >= 15:
			continue
		# Fach: Kiste mit Etikett „Name ×Anzahl“
		var row := slot / 5
		var col := slot % 5
		var pos := Vector3(0.62 + col * 0.53, 0.42 + row * 0.5 + 0.01, sz)
		var b := Node3D.new()
		b.position = pos
		bins_root.add_child(b)
		box(Vector3(0.44, 0.17, 0.36), Vector3(0, 0.085, 0), mat("bin", Color("2c6fb5"), 0.6), b)
		var n := mini(int(it.count), 4)
		for k in n:
			box(Vector3(0.1, 0.06, 0.14), Vector3(-0.15 + k * 0.1, 0.2, 0.02), mat("part_" + str(it.get("kind", "")), Color("a77b4f") if str(it.get("kind", "")) != "ram" else Color("1f6b3a"), 0.7), b)
		label("%s ×%d" % [it.name, int(it.count)], Vector3(0, 0.09, -0.185), PI, 15, Color.WHITE, b)
		slot += 1


func _tool(id: String) -> void:
	var y := 1.45
	match id:
		"tool-kit":
			for k in 7:
				box(Vector3(0.025, 0.2 + (k % 3) * 0.04, 0.02), Vector3(0.65 + k * 0.06, y, -W / 2.0 + 0.04), mat("tool%d" % (k % 3), [Color("b3261e"), Color("e0b326"), Color("2f6fd6")][k % 3], 0.5), tools_root)
			box(Vector3(0.36, 0.14, 0.18), Vector3(2.6, 0.07, 0.0), mat("toolbox", Color("b3261e"), 0.4, 0.3), tools_root)
		"tool-cabletester":
			box(Vector3(0.09, 0.16, 0.04), Vector3(1.3, y, -W / 2.0 + 0.04), mat("tester", Color("e0b326"), 0.5), tools_root)
		"tool-console":
			cyl(0.07, 0.03, Vector3(1.6, y, -W / 2.0 + 0.04), mat("console", Color("49a6ff"), 0.6), tools_root, Vector3(PI / 2.0, 0, 0))
		"tool-laptop":
			box(Vector3(0.32, 0.02, 0.22), Vector3(0.2, 1.075, -W / 2.0 + 0.37), mat("slaptop", Color("c8ccd2"), 0.3, 0.8), tools_root)
			var lid := box(Vector3(0.32, 0.2, 0.01), Vector3(0.2, 1.17, -W / 2.0 + 0.27), mat("slaptop_scr", Color("16304f"), 0.2, 0.0, 0.7), tools_root)
			lid.rotation.x = -0.25
		_:
			box(Vector3(0.12, 0.12, 0.05), Vector3(1.9, y, -W / 2.0 + 0.04), mat("tool_other", Color("6c737d"), 0.5), tools_root)


## Gerät auf der Arbeitsbank zeigen (leer = keins)
func show_device(type: String) -> void:
	for c in device_root.get_children():
		device_root.remove_child(c)
		c.queue_free()
	if type != "":
		device_root.add_child(DeviceItem.model(type))


## Position zum Betreten (innen, an der Hecktür, Blick nach vorn)
func entry_point() -> Vector3:
	return to_global(Vector3(LEN - 0.55, 0, 0.1))


func entry_yaw() -> float:
	return PI / 2.0  # Vorwärts (−sin, −cos) = −X → Richtung Trennwand


func contains(p: Vector3) -> bool:
	var l := to_local(p)
	return l.x > -0.5 and l.x < LEN + 3.0 and absf(l.z) < W
