class_name GameHud
extends Control
## Spiel-HUD der Godot-Welt (G5a), nach src/ui/HUD.ts:
##   oben links   Firmenkarte (Name, Kapital, Reputation, Stufe, XP-Balken), Uhr/Datum/Ort, aktuelles Ziel,
##                Besucher am Empfang, Navigation/Fahrzeug
##   oben rechts  Meldungen (Kern, Simulation, Inventar) mit Art (Info, Erfolg, Warnung, Fehler)
##   oben Mitte   Raumbanner beim Raumwechsel, Leistungsanzeige
##   unten links  Steuerungshilfe (H blendet aus), je nach Lage (zu Fuß, Fahren, Dialog)
## Liest nur – Werte setzt world_main.

const TOAST_SECONDS := 4.2
const MAX_TOASTS := 5

var _company_name: Label
var _status: Label
var _money: Label
var _rep: Label
var _level: Label
var _xp_fill: ColorRect
var _xp_back: ColorRect
var _time: Label
var _date: Label
var _place: Label
var _objective: PanelContainer
var _obj_title: Label
var _obj_desc: Label
var _visitor: PanelContainer
var _visitor_text: Label
var _nav: PanelContainer
var _nav_text: Label
var _toasts: VBoxContainer
var _banner: VBoxContainer
var _banner_label: Label
var _banner_t := 0.0
var _help: PanelContainer
var _help_grid: GridContainer
var _help_mode := ""
var _fps: Label
var help_visible := true
var _xp_ratio := 0.0
var _last_place := ""


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	theme = UiStyle.theme()
	var left := VBoxContainer.new()
	left.position = Vector2(14, 14)
	left.add_theme_constant_override("separation", 8)
	left.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(left)
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 8)
	left.add_child(top)
	top.add_child(_company_card())
	top.add_child(_clock_card())
	_objective = _card(left)
	var ov := _objective.get_child(0) as VBoxContainer
	ov.add_child(_caption("◎  AKTUELLES ZIEL"))
	_obj_title = UiStyle.label("", 15, UiStyle.TEXT)
	_obj_title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_obj_title.custom_minimum_size.x = 330
	ov.add_child(_obj_title)
	_obj_desc = UiStyle.label("", 13, UiStyle.MUTED)
	_obj_desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_obj_desc.custom_minimum_size.x = 330
	ov.add_child(_obj_desc)
	_objective.visible = false
	_visitor = _card(left)
	(_visitor.get_child(0) as VBoxContainer).add_child(_caption("🔔  BESUCHER AM EMPFANG"))
	_visitor_text = UiStyle.label("", 13, UiStyle.TEXT)
	(_visitor.get_child(0) as VBoxContainer).add_child(_visitor_text)
	_visitor.visible = false
	_nav = _card(left)
	(_nav.get_child(0) as VBoxContainer).add_child(_caption("➤  NAVIGATION"))
	_nav_text = UiStyle.label("", 13, UiStyle.TEXT)
	_nav_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_nav_text.custom_minimum_size.x = 330
	(_nav.get_child(0) as VBoxContainer).add_child(_nav_text)
	# Meldungen oben rechts
	_toasts = VBoxContainer.new()
	_toasts.name = "Meldungen"
	_toasts.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	_toasts.offset_left = -400
	_toasts.offset_right = -14
	_toasts.offset_top = 14
	_toasts.add_theme_constant_override("separation", 6)
	_toasts.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_toasts)
	# Raumbanner
	_banner = VBoxContainer.new()
	_banner.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	_banner.offset_top = 90
	_banner.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_banner.alignment = BoxContainer.ALIGNMENT_CENTER
	_banner.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_banner_label = UiStyle.label("", 30, Color.WHITE)
	_banner_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_banner_label.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.7))
	_banner_label.add_theme_constant_override("outline_size", 8)
	_banner.add_child(_banner_label)
	var line := ColorRect.new()
	line.color = UiStyle.ACCENT
	line.custom_minimum_size = Vector2(120, 3)
	line.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_banner.add_child(line)
	_banner.modulate.a = 0.0
	add_child(_banner)
	# Leistungsanzeige
	_fps = UiStyle.label("", 12, UiStyle.MUTED)
	_fps.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	_fps.offset_top = 8
	_fps.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_fps.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_fps.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.8))
	_fps.add_theme_constant_override("outline_size", 4)
	add_child(_fps)
	# Steuerungshilfe unten links (über der Bildschirmkante, neben der Schnellzugriffsleiste)
	_help = PanelContainer.new()
	_help.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 10.0))
	_help.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	_help.offset_left = 14
	_help.offset_bottom = -14
	_help.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_help.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_help_grid = GridContainer.new()
	_help_grid.columns = 2
	_help_grid.add_theme_constant_override("h_separation", 8)
	_help_grid.add_theme_constant_override("v_separation", 3)
	_help.add_child(_help_grid)
	add_child(_help)
	set_help_mode("walk")


func _card(parent: Control) -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 12.0))
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 3)
	p.add_child(v)
	parent.add_child(p)
	return p


func _caption(text: String) -> Label:
	return UiStyle.label(text, 11, UiStyle.MUTED)


func _company_card() -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 12.0))
	p.custom_minimum_size.x = 250
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 5)
	p.add_child(v)
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 8)
	var logo := PanelContainer.new()
	logo.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.ACCENT, 6, UiStyle.ACCENT.lightened(0.3), 0.0))
	logo.custom_minimum_size = Vector2(24, 24)
	var n := UiStyle.label("N", 14, Color.WHITE)
	n.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	n.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	logo.add_child(n)
	head.add_child(logo)
	_company_name = UiStyle.label("Nexus IT Systems", 15, UiStyle.TEXT)
	head.add_child(_company_name)
	v.add_child(head)
	var stats := HBoxContainer.new()
	stats.add_theme_constant_override("separation", 14)
	_money = _stat(stats, "€")
	_rep = _stat(stats, "★")
	_level = _stat(stats, "▲")
	v.add_child(stats)
	_xp_back = ColorRect.new()
	_xp_back.color = Color(0.2, 0.25, 0.32, 0.8)
	_xp_back.custom_minimum_size = Vector2(0, 4)
	_xp_fill = ColorRect.new()
	_xp_fill.color = UiStyle.ACCENT
	_xp_fill.size = Vector2(0, 4)
	_xp_back.add_child(_xp_fill)
	v.add_child(_xp_back)
	_status = UiStyle.label("", 12, UiStyle.WARN)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_status.custom_minimum_size.x = 226
	v.add_child(_status)
	return p


func _stat(parent: Control, icon: String) -> Label:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 4)
	h.add_child(UiStyle.label(icon, 13, UiStyle.ACCENT))
	var l := UiStyle.label("–", 14, UiStyle.TEXT)
	h.add_child(l)
	parent.add_child(h)
	return l


func _clock_card() -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 12.0))
	p.custom_minimum_size.x = 170
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 1)
	p.add_child(v)
	_time = UiStyle.label("--:--", 26, Color.WHITE)
	v.add_child(_time)
	_date = UiStyle.label("", 12, UiStyle.MUTED)
	v.add_child(_date)
	_place = UiStyle.label("", 13, UiStyle.ACCENT.lightened(0.25))
	v.add_child(_place)
	return p


## ---------------------------------------------------------------- Werte
## Firma aus dem Kernzustand; online = mit dem Kern verbunden
func set_company(state: Dictionary, online: bool, status: String) -> void:
	var c: Dictionary = state.get("company", {})
	_company_name.text = str(c.get("name", "Nexus IT Systems"))
	if c.is_empty():
		_money.text = "–"
		_rep.text = "–"
		_level.text = "–"
		_xp_ratio = 0.0
	else:
		var level := int(c.get("level", 1))
		_money.text = CoreClient.format_money(float(c.get("money", 0.0)))
		_rep.text = str(int(c.get("reputation", 0)))
		_level.text = "Stufe %d" % level
		_xp_ratio = clampf(float(c.get("xp", 0)) / float(UiStyle.xp_for_level(level)), 0.0, 1.0)
	_status.text = "" if online else status
	_status.visible = not online


func set_clock(minute: int, day: int, place: String, running: bool) -> void:
	_time.text = "%02d:%02d" % [int(minute / 60) % 24, minute % 60]
	_date.text = "%s · Tag %d%s" % [UiStyle.weekday(day), day, "" if running else " · Uhr steht"]
	_place.text = place
	if place != _last_place:
		if _last_place != "":
			show_banner(place)
		_last_place = place


func set_objective(title: String, desc: String) -> void:
	_objective.visible = title != ""
	_obj_title.text = title
	_obj_desc.text = desc


func set_visitor(text: String) -> void:
	_visitor.visible = text != ""
	_visitor_text.text = text


func set_nav(text: String) -> void:
	_nav.visible = text != ""
	_nav_text.text = text


func set_fps(text: String) -> void:
	_fps.text = text
	_fps.visible = text != ""


func show_banner(name_text: String) -> void:
	_banner_label.text = name_text
	_banner_t = 2.2


## ---------------------------------------------------------------- Meldungen
## kind: info | success | warning | error
func toast(text: String, kind := "info", title := "") -> void:
	var col: Color = {"success": UiStyle.OK, "warning": UiStyle.WARN, "error": UiStyle.ERR}.get(kind, UiStyle.ACCENT)
	var icon: String = {"success": "✓", "warning": "!", "error": "!"}.get(kind, "i")
	var p := PanelContainer.new()
	var s := UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS_SM, UiStyle.BORDER, 10.0)
	s.border_width_left = 3
	s.border_color = col
	p.add_theme_stylebox_override("panel", s)
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 10)
	var badge := UiStyle.label(icon, 15, col)
	badge.custom_minimum_size.x = 14
	badge.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	h.add_child(badge)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 1)
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if title != "":
		v.add_child(UiStyle.label(title, 13, Color.WHITE))
	var t := UiStyle.label(text, 13, UiStyle.TEXT if title == "" else UiStyle.MUTED.lightened(0.25))
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(t)
	h.add_child(v)
	p.add_child(h)
	p.set_meta("t", TOAST_SECONDS)
	_toasts.add_child(p)
	while _toasts.get_child_count() > MAX_TOASTS:
		var old := _toasts.get_child(0)
		_toasts.remove_child(old)
		old.queue_free()


func toast_count() -> int:
	return _toasts.get_child_count()


## ---------------------------------------------------------------- Steuerungshilfe
const HELP := {
	"walk": [["WASD", "Bewegen"], ["Shift", "Rennen"], ["Leertaste", "Springen"], ["E", "Interagieren"], ["Q", "Ablegen"], ["I", "Inventar"], ["1–5", "Schnellzugriff"], ["R", "Benutzen"], ["M", "Stadtplan"], ["Tab", "Firmenmenü"], ["V", "Ansicht"], ["Esc", "Pause"], ["H", "Hilfe aus"]],
	"drive": [["W / S", "Gas / Bremse"], ["A / D", "Lenken"], ["Leertaste", "Handbremse"], ["V", "Fahrersitz / Verfolger"], ["E", "Aussteigen"], ["N", "Nächstes Ziel"], ["M", "Stadtplan"], ["Esc", "Pause"]],
	"dialog": [["Esc", "Schließen"]],
}


func set_help_mode(mode: String) -> void:
	if mode == _help_mode:
		return
	_help_mode = mode
	for c in _help_grid.get_children():
		_help_grid.remove_child(c)
		c.queue_free()
	for row in HELP.get(mode, []):
		_help_grid.add_child(UiStyle.kbd(row[0]))
		_help_grid.add_child(UiStyle.label(row[1], 12, UiStyle.MUTED.lightened(0.2)))


func toggle_help() -> void:
	help_visible = not help_visible
	_help.visible = help_visible


## ---------------------------------------------------------------- Ablauf
func _process(delta: float) -> void:
	for p in _toasts.get_children():
		var t: float = float(p.get_meta("t", 0.0)) - delta
		p.set_meta("t", t)
		if t < 0.35:
			p.modulate.a = clampf(t / 0.35, 0.0, 1.0)
		if t <= 0.0:
			_toasts.remove_child(p)
			p.queue_free()
	if _banner_t > 0.0:
		_banner_t -= delta
		_banner.modulate.a = clampf(minf(_banner_t / 0.5, (2.2 - _banner_t) / 0.25), 0.0, 1.0)
	elif _banner.modulate.a > 0.0:
		_banner.modulate.a = 0.0
	_xp_fill.size = Vector2(_xp_back.size.x * _xp_ratio, 4.0)
