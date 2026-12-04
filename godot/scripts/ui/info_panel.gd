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
var _fields := {}          ## Feld-ID → {type, node(s)} (Eingabefelder, z. B. Geräteannahme)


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


## sections: [{heading, rows: [{label, value, status}], text, list, fields}]; actions: [{label, primary, run: Callable}]
## learn: {topic, text} (Lern-Hinweis wie im Hauptspiel), tag: Kategorie (vor dem Untertitel)
func open(title: String, subtitle: String, sections: Array, actions: Array, learn: Dictionary = {}, tag: String = "") -> void:
	_title.text = title
	_sub.text = ("%s · %s" % [tag, subtitle] if subtitle != "" else tag) if tag != "" else subtitle
	_sub.visible = _sub.text != ""
	for c in _body.get_children():
		c.queue_free()
	for c in _actions.get_children():
		c.queue_free()
	buttons.clear()
	_fields.clear()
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
		for f: Dictionary in s.get("fields", []) if s.get("fields") is Array else []:
			_add_field(f)
	if not learn.is_empty():
		var box := PanelContainer.new()
		box.add_theme_stylebox_override("panel", UiStyle.box(Color(0.25, 0.45, 0.75, 0.16), 8, Color(0.35, 0.55, 0.85, 0.5), 10.0))
		var lv := VBoxContainer.new()
		box.add_child(lv)
		lv.add_child(UiStyle.label("LERNEN · %s" % str(learn.get("topic", "")).to_upper(), 12, UiStyle.MUTED))
		var lt := UiStyle.label(str(learn.get("text", "")), 14)
		lt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		lv.add_child(lt)
		_body.add_child(box)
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


## Eingabefeld (wie InfoField im Hauptspiel): select, checks (Mehrfachauswahl), textarea
func _add_field(f: Dictionary) -> void:
	var id := str(f.get("id", ""))
	var kind := str(f.get("type", "select"))
	_body.add_child(UiStyle.label(str(f.get("label", "")), 14, UiStyle.MUTED))
	var opts: Array = f.get("options", []) if f.get("options") is Array else []
	var val: Variant = f.get("value")
	if kind == "select":
		var ob := OptionButton.new()
		for i in opts.size():
			ob.add_item(str(opts[i].get("label", opts[i].get("value", ""))), i)
			if str(opts[i].get("value", "")) == str(val):
				ob.select(i)
		_body.add_child(ob)
		_fields[id] = {"type": kind, "node": ob, "options": opts}
	elif kind == "checks":
		var boxes: Array[CheckBox] = []
		var checked: Array = val if val is Array else []
		for o: Dictionary in opts:
			var cb := CheckBox.new()
			cb.text = str(o.get("label", o.get("value", "")))
			cb.button_pressed = checked.has(o.get("value"))
			cb.set_meta("value", str(o.get("value", "")))
			_body.add_child(cb)
			boxes.append(cb)
		_fields[id] = {"type": kind, "nodes": boxes}
	else:
		var te := TextEdit.new()
		te.text = str(val) if val != null else ""
		te.custom_minimum_size = Vector2(0, 70)
		te.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
		_body.add_child(te)
		_fields[id] = {"type": kind, "node": te}
	if f.get("hint") != null:
		var h := UiStyle.label(str(f.hint), 12, UiStyle.MUTED)
		h.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_body.add_child(h)


## Aktuelle Werte der Eingabefelder (für die Schaltflächen, wie InfoValues)
func values() -> Dictionary:
	var out := {}
	for id: String in _fields:
		var f: Dictionary = _fields[id]
		match str(f.type):
			"select":
				var ob: OptionButton = f.node
				var opts: Array = f.options
				out[id] = str(opts[ob.selected].get("value", "")) if ob.selected >= 0 and ob.selected < opts.size() else ""
			"checks":
				var vals: Array = []
				for cb: CheckBox in f.nodes:
					if cb.button_pressed:
						vals.append(str(cb.get_meta("value")))
				out[id] = vals
			_:
				out[id] = (f.node as TextEdit).text
	return out


func close() -> void:
	if visible:
		visible = false
		closed.emit()


func _unhandled_input(event: InputEvent) -> void:
	if visible and event is InputEventKey and event.pressed and (event as InputEventKey).keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()
