class_name WorkbenchPanel
extends PanelContainer
## Reparaturfenster an der Arbeitsbank im Transporter (Phase 9): Prüfschritte mit Ergebnissen, Diagnose (Ursache mit
## benötigtem Ersatzteil und Bestand im Fahrzeug), Reparatur, Gerät von der Bank nehmen. Daten: Kern benchInfo();
## Aktionen meldet das Fenster per Signal an world_main, das den Kern aufruft und das Fenster neu füllt.

signal action(kind: String, arg: String)
signal closed

var info: Dictionary = {}
var status_text := ""
var _body: VBoxContainer
var _status: Label
var _fault_pick: OptionButton


func _init() -> void:
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	custom_minimum_size = Vector2(680, 0)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.07, 0.09, 0.13, 0.96)
	style.border_color = Color("3fbf6f")
	style.border_width_top = 3
	style.set_content_margin_all(16)
	style.set_corner_radius_all(8)
	add_theme_stylebox_override("panel", style)
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(650, 520)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	add_child(scroll)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 8)
	_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(_body)


func _label(text: String, size := 15, color := Color("e6edf5"), parent: Control = null) -> Label:
	var l := Label.new()
	l.text = text
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(600, 0)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	(parent if parent else _body).add_child(l)
	return l


func _button(text: String, cb: Callable, primary := false) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(0, 34)
	if primary:
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color("2a9d55")
		sb.set_corner_radius_all(5)
		sb.set_content_margin_all(6)
		b.add_theme_stylebox_override("normal", sb)
	b.pressed.connect(cb)
	return b


func open(data: Dictionary) -> void:
	info = data
	for c in _body.get_children():
		c.queue_free()
	_label("%s · %s" % [data.get("device", "Gerät"), data.get("number", "")], 21, Color.WHITE)
	_label("Arbeitsbank · %s" % str(data.get("vehicle", "")), 13, Color("8a97a8"))
	_label("Fehlerbild laut Kunde: „%s“" % str(data.get("problem", "")), 15, Color("cfe0ff"))
	if bool(data.get("solved", false)):
		_label("✓ Repariert – Funktionstest bestanden. Gerät von der Bank nehmen und dem Kunden zurückgeben.", 16, Color("8ff0ab"))
	else:
		_label("Prüfschritte", 17, Color("ffd27a"))
		for t in data.get("tests", []):
			var row := HBoxContainer.new()
			_body.add_child(row)
			if bool(t.done):
				_label("✓ %s: %s" % [t.label, t.result], 14, Color("d9e2ee"), row)
			else:
				var b := _button("%s (%d Min.)" % [t.label, int(t.minutes)], func() -> void: action.emit("test", str(t.id)))
				b.set_meta("test", str(t.id))
				row.add_child(b)
		_label("Diagnose", 17, Color("ffd27a"))
		_fault_pick = OptionButton.new()
		var sel := -1
		var i := 0
		for f in data.get("faults", []):
			var part := ""
			if f.part != null:
				part = " – Teil: %s (%s)" % [f.part, ("%d im Fahrzeug" % int(f.inVehicle)) if int(f.inVehicle) > 0 else "fehlt im Fahrzeug"]
			_fault_pick.add_item("%s%s" % [f.label, part], i)
			_fault_pick.set_item_metadata(i, str(f.id))
			if str(f.id) == str(data.get("diagnosis", "")):
				sel = i
			i += 1
		if sel >= 0:
			_fault_pick.select(sel)
		_body.add_child(_fault_pick)
		var done_any := Array(data.get("tests", [])).any(func(t: Dictionary) -> bool: return bool(t.done))
		var set_b := _button("Diagnose festlegen", func() -> void: action.emit("diagnose", str(_fault_pick.get_item_metadata(_fault_pick.selected))))
		set_b.disabled = not done_any
		_body.add_child(set_b)
		if not done_any:
			_label("Erst mindestens einen Prüfschritt durchführen.", 13, Color("8a97a8"))
		if data.get("diagnosis") != null:
			var mins := 0
			for f in data.get("faults", []):
				if str(f.id) == str(data.diagnosis):
					mins = int(f.minutes)
			_body.add_child(_button("Reparatur durchführen (%d Min.)" % mins, func() -> void: action.emit("repair", ""), true))
		if int(data.get("failedAttempts", 0)) > 0:
			_label("Fehlversuche bisher: %d" % int(data.failedAttempts), 13, Color("ff9b8f"))
	_status = _label(status_text, 15, Color("8ff0ab"))
	_status.visible = status_text != ""
	var row2 := HBoxContainer.new()
	row2.alignment = BoxContainer.ALIGNMENT_END
	_body.add_child(row2)
	row2.add_child(_button("Gerät von der Arbeitsbank nehmen", func() -> void: action.emit("take", "")))
	row2.add_child(_button("Schließen (Esc)", close))
	visible = true


func set_status(text: String, ok: bool) -> void:
	status_text = text
	if _status and is_instance_valid(_status):
		_status.text = text
		_status.add_theme_color_override("font_color", Color("8ff0ab") if ok else Color("ff9b8f"))
		_status.visible = text != ""


func close() -> void:
	if not visible:
		return
	visible = false
	status_text = ""
	closed.emit()


func _unhandled_input(event: InputEvent) -> void:
	if visible and event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()
