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
	# In der Bildmitte verankert und in alle Richtungen wachsend (bleibt bei jeder Größe zentriert)
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	grow_horizontal = Control.GROW_DIRECTION_BOTH
	grow_vertical = Control.GROW_DIRECTION_BOTH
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
	# Zwei Spalten: Qualität (Teil der Voreinstellung) | Anzeige (bleibt bei Voreinstellungswechsel)
	var columns := HBoxContainer.new()
	columns.add_theme_constant_override("separation", 28)
	_body.add_child(columns)
	var quality_keys: Array = GraphicsSettings.OPTIONS.keys().filter(func(k: String) -> bool: return not k in GraphicsSettings.DISPLAY_KEYS)
	_section(columns, "Qualität", quality_keys)
	_section(columns, "Anzeige", GraphicsSettings.DISPLAY_KEYS)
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


const HINTS := {
	"schatten": "Reichweite und Schärfe der Sonnenschatten (bis 300 m, 4 Kaskaden).",
	"texturen": "Schärfe und Filterung der Oberflächen, Normal-/Rauheitskarten.",
	"sichtweite": "Wie weit gezeichnet wird; Dunst und Ausblenden entfernter Objekte.",
	"beleuchtung": "Umgebungsverdeckung, indirektes Licht, Anzahl echter Nachtlichter.",
	"reflexionen": "Einfach: Himmel und Umgebung. Hoch/Ultra: zusätzlich Bildschirmreflexionen.",
	"effekte": "Leuchten heller Lichter, Wolkendetail, Volumennebel (Ultra).",
	"kantenglaettung": "TAA am ruhigsten; mit Renderauflösung < 100 % wird daraus FSR 2.2.",
	"aufloesung": "Unter 100 % rendert kleiner und skaliert hoch (spart viel Leistung).",
	"verkehr": "Anzahl der KI-Fahrzeuge in der Stadt.",
	"passanten": "Anzahl der Passanten auf den Gehwegen (wirkt sofort). Kostet vor allem Prozessorzeit.",
	"vsync": "An: kein Bildreißen. Adaptiv: VSync nur, wenn die Bildrate reicht.",
	"fps_limit": "Obergrenze der Bildrate (spart Strom und Wärme).",
	"fps_anzeige": "Bildrate und Draw Calls in der Statuszeile anzeigen.",
}


func _section(parent: Container, title: String, keys: Array) -> void:
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 6)
	parent.add_child(col)
	var head := Label.new()
	head.text = title
	head.add_theme_font_size_override("font_size", 16)
	head.modulate = Color("8fb8ff")
	col.add_child(head)
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 14)
	col.add_child(grid)
	for key in keys:
		var l := Label.new()
		l.text = GraphicsSettings.LABELS[key]
		l.tooltip_text = HINTS.get(key, "")
		l.mouse_filter = Control.MOUSE_FILTER_PASS
		l.custom_minimum_size = Vector2(150, 0)
		grid.add_child(l)
		var ob := OptionButton.new()
		ob.tooltip_text = HINTS.get(key, "")
		ob.custom_minimum_size = Vector2(150, 0)
		var values: Array = GraphicsSettings.OPTIONS[key]
		for i in values.size():
			ob.add_item(GraphicsSettings.value_label(values[i]), i)
			if values[i] == settings.get_option(key):
				ob.select(i)
		ob.item_selected.connect(func(i: int) -> void: set_option(key, values[i]))
		grid.add_child(ob)
		_pickers[key] = ob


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
