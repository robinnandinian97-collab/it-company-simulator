class_name InfoPanel
extends PanelContainer
## Allgemeines Info-Fenster (G9d, wie openInfo im Hauptspiel): Titel, Untertitel, Abschnitte (Überschrift mit Zeilen
## „Bezeichnung – Wert“ und Status, Text oder Liste) und Schaltflächen. Wird für die Einbruchsplanung genutzt und
## ist für weitere Oberflächen gedacht (G5b–e).

signal closed

var _body: VBoxContainer
var _title: Label
var _sub: Label
var _actions: HBoxContainer
var buttons: Array[Button] = []


func _init() -> void:
	name = "InfoPanel"
	visible = false
	add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID, UiStyle.RADIUS, UiStyle.BORDER_STRONG, 18.0))
	grow_horizontal = Control.GROW_DIRECTION_BOTH
	grow_vertical = Control.GROW_DIRECTION_BOTH
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	custom_minimum_size = Vector2(560, 0)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	add_child(v)
	_title = UiStyle.label("", 22)
	v.add_child(_title)
	_sub = UiStyle.label("", 14, UiStyle.MUTED)
	v.add_child(_sub)
	var sc := ScrollContainer.new()
	sc.custom_minimum_size = Vector2(540, 360)
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	v.add_child(sc)
	_body = VBoxContainer.new()
	_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_body.add_theme_constant_override("separation", 8)
	sc.add_child(_body)
	_actions = HBoxContainer.new()
	_actions.add_theme_constant_override("separation", 8)
	v.add_child(_actions)


## sections: [{heading, rows: [{label, value, status}], text, list}]; actions: [{label, primary, run: Callable}]
func open(title: String, subtitle: String, sections: Array, actions: Array) -> void:
	_title.text = title
	_sub.text = subtitle
	for c in _body.get_children():
		c.queue_free()
	for c in _actions.get_children():
		c.queue_free()
	buttons.clear()
	for s: Dictionary in sections:
		_body.add_child(UiStyle.label(str(s.get("heading", "")).to_upper(), 12, UiStyle.MUTED))
		if s.has("text"):
			var t := UiStyle.label(str(s.text), 15)
			t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			_body.add_child(t)
		for r: Dictionary in s.get("rows", []):
			var h := HBoxContainer.new()
			var l := UiStyle.label(str(r.get("label", "")), 14, UiStyle.MUTED)
			l.custom_minimum_size.x = 190
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			h.add_child(l)
			var col: Color = {"ok": UiStyle.OK, "warn": UiStyle.WARN, "error": UiStyle.ERR, "muted": UiStyle.MUTED}.get(str(r.get("status", "")), UiStyle.TEXT)
			var val := UiStyle.label(str(r.get("value", "")), 14, col)
			val.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			val.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			h.add_child(val)
			_body.add_child(h)
		for item in s.get("list", []):
			var li := UiStyle.label("• " + str(item), 14)
			li.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			_body.add_child(li)
	for a: Dictionary in actions:
		var run: Callable = a.run
		var b := UiStyle.button(str(a.label), func() -> void:
			close()
			run.call(), "primary" if a.get("primary", false) else "")
		_actions.add_child(b)
		buttons.append(b)
	var cl := UiStyle.button("Schließen", close)
	_actions.add_child(cl)
	visible = true


func close() -> void:
	if visible:
		visible = false
		closed.emit()


func _unhandled_input(event: InputEvent) -> void:
	if visible and event is InputEventKey and event.pressed and (event as InputEventKey).keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()
