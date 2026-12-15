class_name AvatarEditor
extends Control
## G5e · Charakter anpassen (Pausemenü) – Port von src/ui/avatar/AvatarEditor.ts. Optionen, Sperren nach
## Unternehmensstufe, Statur-Regel, „Zufällig“ und „Standard“ liefert der Kern (core/avatarView.ts); die Vorschau ist
## ein Mensch aus G8 (Human) in einem eigenen kleinen 3D-Raum, mit der Maus drehbar, mit Bewegungen und Ausdrücken.
## Speichern über `store.setAvatar` (prüft gesperrte Teile wie im Hauptspiel).

signal closed

## Kernaufruf: func(fn: String, args: Array) -> Dictionary (await)
var core: Callable
## Meldung an das Spiel (Titel, Text, Art)
var toast: Callable
var look: Dictionary = {}
var data: Dictionary = {}
var human: Human
var motion := {"motion": "stehen", "action": ""}
var expression := "neutral"
var _options: VBoxContainer
var _scroll: ScrollContainer
var _status: Label
var _save_btn: Button
var _motion_bar: HFlowContainer
var _expr_bar: HFlowContainer
var _vp: SubViewport
var _stage: Node3D
var _yaw := 0.4
var _drag := false
var _busy := false


func _init() -> void:
	name = "Charaktereditor"
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	var shade := ColorRect.new()
	shade.color = Color(0, 0, 0, 0.65)
	shade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(shade)
	var win := PanelContainer.new()
	win.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID, UiStyle.RADIUS, UiStyle.BORDER_STRONG, 18.0))
	win.set_anchors_preset(Control.PRESET_FULL_RECT)
	win.anchor_left = 0.08
	win.anchor_right = 0.92
	win.anchor_top = 0.06
	win.anchor_bottom = 0.94
	add_child(win)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	win.add_child(v)
	v.add_child(UiStyle.label("Charakter anpassen", 24))
	v.add_child(UiStyle.label("Dein Aussehen als Chef/in von Nexus IT Systems.", 14, UiStyle.MUTED))
	var body := HBoxContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 16)
	v.add_child(body)
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_child(_scroll)
	_options = VBoxContainer.new()
	_options.name = "Optionen"
	_options.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_options.add_theme_constant_override("separation", 6)
	_scroll.add_child(_options)
	# Vorschau
	var prev := VBoxContainer.new()
	prev.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_child(prev)
	var svc := SubViewportContainer.new()
	svc.name = "Vorschau"
	svc.stretch = true
	svc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	svc.custom_minimum_size = Vector2(320, 380)
	svc.gui_input.connect(_on_preview_input)
	prev.add_child(svc)
	_vp = SubViewport.new()
	_vp.own_world_3d = true
	_vp.msaa_3d = Viewport.MSAA_4X
	svc.add_child(_vp)
	_build_stage()
	prev.add_child(UiStyle.label("Ziehen zum Drehen", 12, UiStyle.DIM))
	prev.add_child(UiStyle.label("ANIMATION", 12, UiStyle.ACCENT))
	_motion_bar = HFlowContainer.new()
	prev.add_child(_motion_bar)
	prev.add_child(UiStyle.label("AUSDRUCK", 12, UiStyle.ACCENT))
	_expr_bar = HFlowContainer.new()
	prev.add_child(_expr_bar)
	_status = UiStyle.label("", 13, UiStyle.MUTED)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(_status)
	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 8)
	v.add_child(actions)
	actions.add_child(UiStyle.button("Zufällig", func() -> void: _apply_call("core.avatarRandom", [])))
	actions.add_child(UiStyle.button("Standard", func() -> void: _apply_call("core.avatarDefault", [])))
	var sp := Control.new()
	sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	actions.add_child(sp)
	actions.add_child(UiStyle.button("Abbrechen", func() -> void: close()))
	_save_btn = UiStyle.button("Speichern", func() -> void: save(), "primary")
	_save_btn.name = "Speichern"
	actions.add_child(_save_btn)


func _build_stage() -> void:
	_stage = Node3D.new()
	_vp.add_child(_stage)
	var env := WorldEnvironment.new()
	var e := Environment.new()
	e.background_mode = Environment.BG_COLOR
	e.background_color = Color("0d1219")
	e.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	e.ambient_light_color = Color("c8d2e6")
	e.ambient_light_energy = 0.55
	e.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.environment = e
	_stage.add_child(env)
	var key := DirectionalLight3D.new()
	key.rotation = Vector3(deg_to_rad(-40), deg_to_rad(35), 0)
	key.light_energy = 1.6
	key.shadow_enabled = true
	_stage.add_child(key)
	var rim := DirectionalLight3D.new()
	rim.rotation = Vector3(deg_to_rad(-20), deg_to_rad(-140), 0)
	rim.light_color = Color("9cc4ff")
	rim.light_energy = 0.7
	_stage.add_child(rim)
	var floor_ := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.9
	cyl.bottom_radius = 0.9
	cyl.height = 0.02
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color("223a4d")
	fm.roughness = 0.95
	cyl.material = fm
	floor_.mesh = cyl
	floor_.position.y = -0.01
	_stage.add_child(floor_)
	var cam := Camera3D.new()
	cam.fov = 30
	cam.position = Vector3(0, 1.05, 4.1)
	cam.look_at_from_position(cam.position, Vector3(0, 0.95, 0))
	_stage.add_child(cam)


func is_open() -> bool:
	return visible


func open() -> void:
	visible = true
	await _apply_call("core.avatarEditor", [])


func close() -> void:
	if not visible:
		return
	visible = false
	if human:
		human.queue_free()
		human = null
	closed.emit()


func _call(fn: String, args: Array) -> Dictionary:
	if not core.is_valid():
		return {"ok": false, "error": "kein Kern"}
	return await core.call(fn, args)


func _apply_call(fn: String, args: Array) -> void:
	while _busy:
		await get_tree().process_frame
	_busy = true
	var r := await _call(fn, args)
	_busy = false
	if not r.get("ok", false) or not r.value is Dictionary:
		_status.text = str(r.get("error", "Der Charakter-Editor braucht den Spielkern."))
		return
	var old_look := look
	data = r.value
	look = data.look
	_render()
	if JSON.stringify(old_look) != JSON.stringify(look) or human == null:
		_rebuild()


func _rebuild() -> void:
	if human:
		_stage.remove_child(human)
		human.queue_free()
	human = Human.create(look, 7)
	_stage.add_child(human)
	human.rotation.y = _yaw
	human.set_motion(str(motion.motion), str(motion.action))
	human.expression = expression


func _process(delta: float) -> void:
	if visible and human:
		human.rotation.y = _yaw
		human.update(delta)


func _on_preview_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		_drag = e.pressed
	elif e is InputEventMouseMotion and _drag:
		_yaw += e.relative.x * 0.01


# ------------------------------------------------------------------ Optionen

func _render() -> void:
	var keep := _scroll.scroll_vertical
	for c in _options.get_children():
		_options.remove_child(c)
		c.queue_free()
	for sec: Dictionary in data.get("sections", []):
		_options.add_child(UiStyle.label(str(sec.title).to_upper(), 12, UiStyle.ACCENT))
		for row: Dictionary in sec.rows:
			_options.add_child(_row(row))
	_scroll.set_deferred("scroll_vertical", keep)
	_status.text = str(data.get("status", ""))
	_status.add_theme_color_override("font_color", UiStyle.MUTED if data.get("canSave", true) else UiStyle.WARN)
	_save_btn.disabled = not bool(data.get("canSave", true))
	_bars()


func _row(row: Dictionary) -> Control:
	var h := HBoxContainer.new()
	h.name = "Zeile_%s" % row.key
	h.add_theme_constant_override("separation", 8)
	var l := UiStyle.label(str(row.label), 14, UiStyle.MUTED)
	l.custom_minimum_size.x = 130
	h.add_child(l)
	var key := str(row.key)
	match str(row.kind):
		"cycle":
			h.add_child(UiStyle.button("‹", func() -> void: _apply_call("core.avatarStep", [look, key, -1])))
			var val := UiStyle.label(str(row.name) + (" · ab Stufe %d" % int(row.need) if row.locked else ""), 14, UiStyle.WARN if row.locked else UiStyle.TEXT)
			val.name = "Wert"
			val.custom_minimum_size.x = 190
			val.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			h.add_child(val)
			h.add_child(UiStyle.button("›", func() -> void: _apply_call("core.avatarStep", [look, key, 1])))
		"swatch", "index":
			var flow := HFlowContainer.new()
			flow.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var colors: Array = row.colors
			for i in colors.size():
				var c := str(colors[i])
				var on := (str(row.value).to_lower() == c.to_lower()) if row.kind == "swatch" else int(row.value) == i
				var b := Button.new()
				b.custom_minimum_size = Vector2(24, 24)
				b.add_theme_stylebox_override("normal", UiStyle.box(Color(c), 5, Color.WHITE if on else Color(1, 1, 1, 0.15), 2.0, 2 if on else 1))
				b.add_theme_stylebox_override("hover", UiStyle.box(Color(c).lightened(0.1), 5, Color.WHITE, 2.0, 2))
				var v: Variant = c if row.kind == "swatch" else i
				b.pressed.connect(func() -> void: _apply_call("core.avatarSet", [look, key, v]))
				flow.add_child(b)
			h.add_child(flow)
		"chips":
			for i in int(row.count):
				var idx := i
				h.add_child(UiStyle.button(str(i + 1), func() -> void: _apply_call("core.avatarSet", [look, key, idx]), "primary" if int(row.value) == i else ""))
		"range":
			var sl := HSlider.new()
			sl.min_value = float(row.min)
			sl.max_value = float(row.max)
			sl.step = float(row.step)
			sl.value = float(row.value)
			sl.custom_minimum_size.x = 180
			sl.drag_ended.connect(func(_changed: bool) -> void: _apply_call("core.avatarSet", [look, key, sl.value]))
			h.add_child(sl)
			h.add_child(UiStyle.label(str(row.text), 13, UiStyle.MUTED))
		"toggle":
			var cb := CheckButton.new()
			cb.button_pressed = bool(row.value)
			cb.toggled.connect(func(on: bool) -> void: _apply_call("core.avatarSet", [look, key, on]))
			h.add_child(cb)
	return h


func _bars() -> void:
	for c in _motion_bar.get_children():
		c.queue_free()
	for c in _expr_bar.get_children():
		c.queue_free()
	for m: Dictionary in data.get("motions", []):
		var mm := m
		_motion_bar.add_child(UiStyle.button(str(m.label), func() -> void:
			motion = {"motion": str(mm.motion), "action": str(mm.action)}
			if human:
				human.set_motion(str(mm.motion), str(mm.action))
			_bars(), "primary" if m.motion == motion.motion and m.action == motion.action else ""))
	for e: Dictionary in data.get("expressions", []):
		var id := str(e.id)
		_expr_bar.add_child(UiStyle.button(str(e.label), func() -> void:
			expression = id
			if human:
				human.expression = id
			_bars(), "primary" if id == expression else ""))


func save() -> void:
	var r := await _call("store.setAvatar", [look])
	var err := ViewBlocks.result_error(r)
	if err != "":
		if toast.is_valid():
			toast.call("Charakter", err, "warning")
		return
	if toast.is_valid():
		toast.call("Charakter", "Dein Charakter wurde gespeichert.", "success")
	close()
