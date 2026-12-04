class_name ToolPanel
extends Control
## G5d · Werkzeugfenster aus dem Hauptspiel (Server-Manager …): Die Oberflächenklasse läuft im Kern (core/uiBridge.ts,
## core.panel*), Godot zeigt ihre Momentaufnahmen mit ViewBlocks und meldet Klicks, Eingaben und Enter zurück.
## Esc schließt; schließt sich die Oberfläche selbst (z. B. Schließen-Knopf), meldet der Kern open = false.

signal closed
## Oberfläche will nach dem Schließen ins Firmenmenü (z. B. PC-Montage → „Zum Großhandel“)
signal goto_requested(section: String)

## Kernaufruf: func(fn: String, args: Array) -> Dictionary (await)
var core: Callable
var kind := ""
var _content: VBoxContainer
## G12: 3D-Vorschau der PC-Montage (wie der eigene Renderer im Montage-Fenster des Hauptspiels), mit der Maus drehbar
var preview: VBoxContainer
var preview_model: PcModel
var _pivot: Node3D
var _preview_hint: Label
var _spin_pause := 0.0
var _base_yaw := -1.1      ## Mittelstellung der Vorschau (offene Seite schräg zur Kamera); Ziehen verschiebt sie
var _scroll: ScrollContainer
var _picks := {}
var _busy := false
var _sig := ""
var _t := 0.0
## Minispiel läuft (Kern meldet live) → schneller aktualisieren, Leertaste weiterleiten
var live := false
## Ergebnis von „Zeiger gedrückt“ – erst nach dem Loslassen zeichnen, sonst ersetzt der Neuaufbau die Fläche mitten im Zug
var _held: Variant = null


func _init() -> void:
	name = "Werkzeugfenster"
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	var shade := ColorRect.new()
	shade.color = Color(0, 0, 0, 0.6)
	shade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(shade)
	var win := PanelContainer.new()
	win.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID, UiStyle.RADIUS, UiStyle.BORDER_STRONG, 0.0))
	win.set_anchors_preset(Control.PRESET_FULL_RECT)
	win.anchor_left = 0.03
	win.anchor_right = 0.97
	win.anchor_top = 0.04
	win.anchor_bottom = 0.96
	add_child(win)
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	win.add_child(_scroll)
	var m := MarginContainer.new()
	m.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for side in ["left", "right", "top", "bottom"]:
		m.add_theme_constant_override("margin_" + side, 18)
	_scroll.add_child(m)
	_content = VBoxContainer.new()
	_content.name = "Inhalt"
	_content.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_content.add_theme_constant_override("separation", 10)
	m.add_child(_content)


func _input(e: InputEvent) -> void:
	if visible and live and e is InputEventKey and e.pressed and not e.echo and e.keycode == KEY_SPACE:
		get_viewport().set_input_as_handled()
		send_key("Space")


## Taste an die Oberfläche im Kern (Minispiele)
func send_key(code: String) -> void:
	var r := await _call("core.panelKey", [kind, code])
	_apply(r, false)


func _call(fn: String, args: Array = []) -> Dictionary:
	if not core.is_valid():
		return {"ok": false, "error": "kein Kern"}
	return await core.call(fn, args)


## Oberfläche öffnen (args wie open() der Klasse, z. B. Modus „own“/„exercise“/„project“ des Server-Managers)
func open(k: String, args: Array = []) -> void:
	kind = k
	visible = true
	var r := await _call("core.panelOpen", [k] + args)
	_apply(r, true)


func close() -> void:
	if not visible:
		return
	visible = false
	_call("core.panelClose", [kind])
	closed.emit()


func _apply(r: Dictionary, reset: bool) -> void:
	if not r.get("ok", false) or not r.value is Dictionary:
		_render([{"type": "text", "text": str(r.get("error", "Diese Oberfläche braucht den Spielkern.")), "style": "err"}], reset)
		return
	if not bool(r.value.get("open", true)):
		visible = false
		closed.emit()
		if str(r.value.get("goto", "")) != "":
			goto_requested.emit(str(r.value.goto))
		return
	live = bool(r.value.get("live", false))
	_render(r.value.blocks, reset)
	_sig = _state_sig()


func _render(blocks: Array, reset: bool) -> void:
	var keep := _scroll.scroll_vertical
	for c in _content.get_children():
		_content.remove_child(c)
		if c != preview:
			c.queue_free()
	_picks = {}
	if kind == "pcbuild":
		if preview == null:
			_make_preview()
		_content.add_child(preview)
		_refresh_model()
	ViewBlocks.render(blocks, _content, _picks, func(a: Dictionary, p: Dictionary) -> void: _event(a, p))
	if reset:
		_scroll.scroll_vertical = 0
	else:
		_scroll.set_deferred("scroll_vertical", keep)


func _event(a: Dictionary, picks: Dictionary) -> void:
	if not a.has("h"):
		return
	# Klicks während eines laufenden Ereignisses nacheinander abarbeiten (nicht verwerfen)
	while _busy:
		await get_tree().process_frame
	_busy = true
	if not a.has("key") and not a.has("pointer"):
		Sfx.play("click", 0.5)
	var forms := {}
	for k in picks:
		forms[str(k)] = picks[k]
	var r: Dictionary
	if a.has("pointer"):
		r = await _call("core.panelPointer", [kind, int(a.h), str(a.pointer), float(a.x), float(a.y)])
	else:
		r = await _call("core.panelEvent", [kind, int(a.h), forms, a.get("value"), a.get("key")])
	_busy = false
	if a.get("pointer") == "pointerdown":
		_held = r
		return
	_held = null
	_apply(r, false)


## Spielstand, von dem die Oberfläche abhängt (Serverumgebungen, Aufträge) – nur bei Änderung neu holen
func _make_preview() -> void:
	preview = VBoxContainer.new()
	preview.name = "PC_Vorschau"
	_preview_hint = UiStyle.label("3D-Vorschau · mit gedrückter Maustaste drehen", 13, UiStyle.MUTED)
	preview.add_child(_preview_hint)
	var box := SubViewportContainer.new()
	box.stretch = true
	box.custom_minimum_size = Vector2(0, 300)
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseMotion and (e as InputEventMouseMotion).button_mask & MOUSE_BUTTON_MASK_LEFT:
			_base_yaw += (e as InputEventMouseMotion).relative.x * 0.012
			_pivot.rotation.y = _base_yaw
			_pivot.rotation.x = clampf(_pivot.rotation.x + (e as InputEventMouseMotion).relative.y * 0.006, -0.5, 0.6)
			_spin_pause = 4.0)
	preview.add_child(box)
	var vp := SubViewport.new()
	vp.own_world_3d = true
	vp.msaa_3d = Viewport.MSAA_2X
	box.add_child(vp)
	var we := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("10161f")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.62, 0.66, 0.75)
	env.ambient_light_energy = 0.7
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	we.environment = env
	vp.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(-0.9, 0.7, 0.0)
	sun.light_energy = 1.5
	vp.add_child(sun)
	var fill := OmniLight3D.new()
	fill.position = Vector3(0.7, 0.5, 0.6)
	fill.light_energy = 0.9
	fill.omni_range = 3.0
	vp.add_child(fill)
	_pivot = Node3D.new()
	_pivot.rotation.y = -1.1   # offene Seite (+X) schräg zur Kamera
	vp.add_child(_pivot)
	preview_model = PcModel.new()
	preview_model.position = Vector3(0, -0.23, 0)
	_pivot.add_child(preview_model)
	var cam := Camera3D.new()
	cam.fov = 38.0
	vp.add_child(cam)
	cam.look_at_from_position(Vector3(0.0, 0.32, 1.05), Vector3(0, 0.0, 0))


func _refresh_model() -> void:
	var r := await _call("core.pcModel", ["main"])
	if preview_model and r.get("ok", false) and r.value is Dictionary:
		preview_model.build(r.value)
		_preview_hint.text = "3D-Vorschau · mit gedrückter Maustaste drehen" if preview_model.part_count > 0 else "3D-Vorschau · noch kein Gehäuse eingebaut"


func _state_sig() -> String:
	var st: Dictionary = CoreClient.state
	var c: Dictionary = st.get("company", {}) if st.get("company") is Dictionary else {}
	var t: Dictionary = st.get("time", {}) if st.get("time") is Dictionary else {}
	if kind == "netlab":
		return str(hash(JSON.stringify([st.get("lab"), st.get("tickets")])))
	if kind == "keller":
		return str(hash(JSON.stringify([st.get("underground"), c.get("money"), c.get("level"), st.get("inventory"), st.get("night"), st.get("gearShop"), t.get("day"), int(t.get("minute", 0)) >> 4])))
	return str(hash(JSON.stringify([st.get("srv"), st.get("tickets"), c.get("name")])))


func _process(delta: float) -> void:
	if visible and preview and preview.is_inside_tree():
		_spin_pause -= delta
		if _spin_pause <= 0.0:
			_pivot.rotation.y = lerpf(_pivot.rotation.y, _base_yaw + sin(Time.get_ticks_msec() / 4000.0) * 0.7, minf(1.0, delta * 2.0))
	if not visible or _busy:
		return
	# gedrückt, aber kein Loslassen auf der Fläche (Maus außerhalb losgelassen) → Ansicht trotzdem aktualisieren
	if _held != null and not Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
		var h: Dictionary = _held
		_held = null
		_apply(h, false)
		return
	_t -= delta
	if _t > 0.0:
		return
	_t = 0.08 if live else 0.5
	var sg := _state_sig()
	if live or sg != _sig:
		_sig = sg
		var r := await _call("core.panelView", [kind])
		_apply(r, false)
