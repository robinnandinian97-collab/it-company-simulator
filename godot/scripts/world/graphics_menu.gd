class_name GraphicsMenu
extends PanelContainer
## Grafikmenü (Phase 10, Taste F10): Voreinstellung Niedrig/Mittel/Hoch/Ultra und Einzeloptionen. Jede Änderung wird
## sofort angewendet und gespeichert (Signal changed → world_main speichert und wendet an).

signal changed
signal closed

var settings: GraphicsSettings
var _body: VBoxContainer
var _pickers := {}


func _init() -> void:
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	custom_minimum_size = Vector2(520, 0)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.06, 0.08, 0.11, 0.96)
	style.border_color = Color("3b8cff")
	style.border_width_top = 3
	style.set_content_margin_all(18)
	style.set_corner_radius_all(8)
	add_theme_stylebox_override("panel", style)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 8)
	add_child(_body)


func open() -> void:
	for c in _body.get_children():
		c.queue_free()
	_pickers.clear()
	var title := Label.new()
	title.text = "Grafik"
	title.add_theme_font_size_override("font_size", 22)
	_body.add_child(title)
	var presets := HBoxContainer.new()
	_body.add_child(presets)
	for p in GraphicsSettings.PRESETS:
		var b := Button.new()
		b.text = p.capitalize()
		b.toggle_mode = true
		b.button_pressed = settings.preset == p
		b.custom_minimum_size = Vector2(110, 34)
		b.pressed.connect(func() -> void: choose_preset(p))
		presets.add_child(b)
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 16)
	_body.add_child(grid)
	for key in GraphicsSettings.OPTIONS.keys():
		var l := Label.new()
		l.text = GraphicsSettings.LABELS[key]
		grid.add_child(l)
		var ob := OptionButton.new()
		var values: Array = GraphicsSettings.OPTIONS[key]
		for i in values.size():
			ob.add_item(str(values[i]).capitalize() if values[i] is String else str(values[i]), i)
			if values[i] == settings.get_option(key):
				ob.select(i)
		ob.item_selected.connect(func(i: int) -> void: set_option(key, values[i]))
		grid.add_child(ob)
		_pickers[key] = ob
	var hint := Label.new()
	hint.text = "Aktuell: %s · Änderungen wirken sofort (Verkehr ab dem nächsten Start)." % settings.preset.capitalize()
	hint.modulate = Color(1, 1, 1, 0.6)
	hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	hint.custom_minimum_size = Vector2(480, 0)
	_body.add_child(hint)
	var close_b := Button.new()
	close_b.text = "Schließen (F10)"
	close_b.pressed.connect(close)
	_body.add_child(close_b)
	visible = true


func choose_preset(p: String) -> void:
	settings.apply_preset(p)
	changed.emit()
	open()


func set_option(key: String, value: Variant) -> void:
	settings.set_option(key, value)
	changed.emit()


func close() -> void:
	if not visible:
		return
	visible = false
	closed.emit()
