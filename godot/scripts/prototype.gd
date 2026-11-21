extends Node3D
## Prototyp (Phase 2/3): zeigt Live-Daten aus dem Spielkern in einer 3D-Szene und ändert sie über Kernaufrufe.
## SSD-Beispiel (Phase 3): „SSD verbauen“ nimmt eine SSD aus dem Lager des Kerns – die Vite-Oberfläche im
## Client-Modus zeigt den neuen Lagerbestand sofort; ein Kauf in der Oberfläche erscheint hier ebenso sofort.
## (Die eigentliche Spielwelt folgt ab Phase 4.)

const SSD_ID := "ssd-500"
const SSD_NAME := "NVMe-SSD 500 GB"

var _money_label: Label3D
var _cube: MeshInstance3D
var _hud: Label
var _status: Label
var _clock_button: Button
var _stock: Label
var _ssd_button: Button
var _last_money := 0.0
var _flash := 0.0


func _ready() -> void:
	_build_scene()
	CoreClient.state_changed.connect(_on_state_changed)
	CoreClient.core_event.connect(_on_core_event)
	CoreClient.connected.connect(_refresh)
	CoreClient.disconnected.connect(_refresh)
	_refresh()
	if "--selftest" in OS.get_cmdline_user_args():
		_selftest()


## Automatischer Ende-zu-Ende-Test (godot … -- --selftest): verbinden, buchen, Patch abwarten, beenden
func _selftest() -> void:
	get_tree().create_timer(15.0).timeout.connect(func() -> void:
		print("SELFTEST FEHLER: Zeitüberschreitung (%s)" % CoreClient.status_text)
		get_tree().quit(1))
	if not CoreClient.online:
		await CoreClient.connected
	var before := float(CoreClient.state.get("company", {}).get("money", 0.0))
	print("SELFTEST verbunden, Kapital %s" % CoreClient.format_money(before))
	var r: Dictionary = await CoreClient.call_core("company.addTransaction", [100, "Selbsttest Godot"])
	if not r.ok:
		print("SELFTEST FEHLER: %s" % r.error)
		get_tree().quit(1)
		return
	while float(CoreClient.state.get("company", {}).get("money", 0.0)) != before + 100.0:
		await CoreClient.state_changed
	print("SELFTEST Buchung OK: Kernaufruf %s, Patch empfangen, Kapital jetzt %s" % [CoreClient.format_money(float(r.value)), CoreClient.format_money(before + 100.0)])
	# SSD-Beispiel: einlagern, dann verbauen – jeweils muss der Patch des Kerns ankommen
	var stock := _ssd_stock()
	r = await CoreClient.call_core("store.addInventory", [SSD_ID, 1])
	while _ssd_stock() != stock + 1:
		await CoreClient.state_changed
	r = await CoreClient.call_core("store.addInventory", [SSD_ID, -1])
	if not r.ok:
		print("SELFTEST FEHLER: %s" % r.error)
		get_tree().quit(1)
		return
	while _ssd_stock() != stock:
		await CoreClient.state_changed
	print("SELFTEST OK: SSD eingelagert und verbaut, Lager %d → %d → %d" % [stock, stock + 1, stock])
	get_tree().quit(0)


func _build_scene() -> void:
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color("0f151e")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color("9fb0c4")
	env.environment.ambient_light_energy = 0.5
	env.environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	add_child(env)

	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, 35, 0)
	sun.shadow_enabled = true
	add_child(sun)

	var floor_mesh := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(12, 12)
	floor_mesh.mesh = plane
	var floor_mat := StandardMaterial3D.new()
	floor_mat.albedo_color = Color("2a3242")
	floor_mesh.material_override = floor_mat
	add_child(floor_mesh)

	_cube = MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(1.2, 1.2, 1.2)
	_cube.mesh = box
	var cube_mat := StandardMaterial3D.new()
	cube_mat.albedo_color = Color("3b8cff")
	cube_mat.metallic = 0.3
	cube_mat.roughness = 0.35
	_cube.material_override = cube_mat
	_cube.position = Vector3(0, 1.2, 0)
	add_child(_cube)

	_money_label = Label3D.new()
	_money_label.font_size = 96
	_money_label.pixel_size = 0.004
	_money_label.position = Vector3(0, 2.6, 0)
	_money_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	add_child(_money_label)

	var cam := Camera3D.new()
	cam.position = Vector3(0, 2.4, 5.2)
	cam.rotation_degrees = Vector3(-12, 0, 0)
	add_child(cam)

	var ui := CanvasLayer.new()
	add_child(ui)
	var panel := VBoxContainer.new()
	panel.position = Vector2(16, 16)
	ui.add_child(panel)
	_status = Label.new()
	panel.add_child(_status)
	_hud = Label.new()
	panel.add_child(_hud)
	var book := Button.new()
	book.text = "Testbuchung +100 € (Kernaufruf)"
	book.pressed.connect(_on_book_pressed)
	panel.add_child(book)
	_clock_button = Button.new()
	_clock_button.toggle_mode = true
	_clock_button.text = "Spieluhr laufen lassen"
	_clock_button.toggled.connect(func(on: bool) -> void: CoreClient.set_clock_running(on))
	panel.add_child(_clock_button)
	_stock = Label.new()
	panel.add_child(_stock)
	_ssd_button = Button.new()
	_ssd_button.text = "SSD verbauen (Lager −1)"
	_ssd_button.pressed.connect(_on_ssd_pressed)
	panel.add_child(_ssd_button)


func _process(delta: float) -> void:
	_cube.rotate_y(delta * 0.6)
	if _flash > 0.0:
		_flash = maxf(0.0, _flash - delta)
		_money_label.modulate = Color(0.55, 1.0, 0.6).lerp(Color.WHITE, 1.0 - _flash)
	_status.text = CoreClient.status_text
	if CoreClient.online:
		var c: Dictionary = CoreClient.clock
		_hud.text = "Tag %d · %s Uhr · Uhr %s" % [int(c.get("day", 1)), CoreClient.format_clock(int(c.get("minute", 0))), "läuft" if c.get("running", false) else "steht"]


func _on_state_changed(keys: Array) -> void:
	if keys.has("company") or keys.has("inventory"):
		_refresh()


func _ssd_stock() -> int:
	return int(CoreClient.state.get("inventory", {}).get(SSD_ID, 0))


func _on_ssd_pressed() -> void:
	if _ssd_stock() < 1:
		_status.text = "Keine %s auf Lager – in der Oberfläche beim Großhandel kaufen." % SSD_NAME
		return
	var r: Dictionary = await CoreClient.call_core("store.addInventory", [SSD_ID, -1])
	if not r.ok:
		_status.text = "Fehler: %s" % r.error


func _refresh() -> void:
	if not CoreClient.online:
		_money_label.text = "Spielkern nicht verbunden"
		_stock.text = ""
		_ssd_button.disabled = true
		return
	_stock.text = "Lager: %s × %d" % [SSD_NAME, _ssd_stock()]
	_ssd_button.disabled = _ssd_stock() < 1
	var company: Dictionary = CoreClient.state.get("company", {})
	var money := float(company.get("money", 0.0))
	if money != _last_money:
		_flash = 1.0
		_last_money = money
	_money_label.text = "%s\n%s · Stufe %d" % [CoreClient.format_money(money), str(company.get("name", "")), int(company.get("level", 1))]


func _on_book_pressed() -> void:
	var r: Dictionary = await CoreClient.call_core("company.addTransaction", [100, "Testbuchung aus Godot"])
	if not r.ok:
		_status.text = "Fehler: %s" % r.error


func _on_core_event(event_name: String, data: Variant) -> void:
	if event_name == "notify" and data is Dictionary:
		print("[Kern] %s: %s" % [str(data.get("title", "")), str(data.get("text", ""))])
