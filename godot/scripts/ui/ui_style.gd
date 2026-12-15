class_name UiStyle
extends RefCounted
## Gemeinsames Aussehen der Godot-Oberfläche (G5a) – Farben und Formen wie im Hauptspiel (src/ui/styles.css):
## dunkle, leicht durchscheinende Karten, blauer Akzent, abgerundete Ecken, Tastenkappen.

const BG := Color("0b0f14")
const PANEL := Color(0.051, 0.071, 0.102, 0.86)
const PANEL_SOLID := Color("0f151e")
const BORDER := Color(0.47, 0.59, 0.75, 0.16)
const BORDER_STRONG := Color(0.47, 0.59, 0.75, 0.3)
const TEXT := Color("e6edf5")
const MUTED := Color("8a97a8")
const DIM := Color("5d6a7b")
const ACCENT := Color("3b8cff")
const ACCENT_SOFT := Color(0.231, 0.549, 1.0, 0.14)
const OK := Color("30d158")
const WARN := Color("ffb020")
const ERR := Color("ff5a52")
const RADIUS := 10
const RADIUS_SM := 6

static var _theme: Theme


static func box(bg := PANEL, radius := RADIUS, border := BORDER, margin := 12.0, border_w := 1) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.set_corner_radius_all(radius)
	s.border_color = border
	s.set_border_width_all(border_w)
	s.set_content_margin_all(margin)
	s.anti_aliasing = true
	return s


## Theme für alle Fenster und Menüs (einmal erzeugt)
static func theme() -> Theme:
	if _theme:
		return _theme
	var t := Theme.new()
	t.default_font_size = 15
	t.set_color("font_color", "Label", TEXT)
	t.set_stylebox("panel", "PanelContainer", box())
	t.set_stylebox("panel", "Panel", box())
	# Schaltflächen
	t.set_stylebox("normal", "Button", box(Color(0.12, 0.16, 0.22, 0.9), RADIUS_SM, BORDER_STRONG, 9.0))
	t.set_stylebox("hover", "Button", box(Color(0.16, 0.21, 0.29, 0.95), RADIUS_SM, ACCENT.lerp(BORDER_STRONG, 0.4), 9.0))
	t.set_stylebox("pressed", "Button", box(ACCENT.darkened(0.35), RADIUS_SM, ACCENT, 9.0))
	t.set_stylebox("disabled", "Button", box(Color(0.1, 0.12, 0.15, 0.6), RADIUS_SM, BORDER, 9.0))
	var focus := box(Color(0, 0, 0, 0), RADIUS_SM, ACCENT, 9.0, 2)
	focus.draw_center = false
	t.set_stylebox("focus", "Button", focus)
	t.set_color("font_color", "Button", TEXT)
	t.set_color("font_hover_color", "Button", Color.WHITE)
	t.set_color("font_disabled_color", "Button", DIM)
	t.set_color("font_color", "CheckButton", TEXT)
	for st in ["normal", "hover", "pressed", "disabled", "focus", "hover_pressed"]:
		t.set_stylebox(st, "CheckButton", StyleBoxEmpty.new())
	for cls in ["OptionButton"]:
		for st in ["normal", "hover", "pressed", "disabled", "focus"]:
			t.set_stylebox(st, cls, t.get_stylebox(st, "Button"))
		t.set_color("font_color", cls, TEXT)
	# Eingabefeld (DEV-Konsole)
	t.set_stylebox("normal", "LineEdit", box(Color(0.04, 0.06, 0.08, 0.95), RADIUS_SM, BORDER_STRONG, 8.0))
	t.set_stylebox("focus", "LineEdit", box(Color(0.04, 0.06, 0.08, 0.95), RADIUS_SM, ACCENT, 8.0))
	t.set_color("font_color", "LineEdit", TEXT)
	# Schieberegler
	var track := box(Color(0.2, 0.25, 0.32), 3, Color(0, 0, 0, 0), 0.0, 0)
	track.content_margin_top = 3
	track.content_margin_bottom = 3
	t.set_stylebox("slider", "HSlider", track)
	var fill := box(ACCENT, 3, Color(0, 0, 0, 0), 0.0, 0)
	fill.content_margin_top = 3
	fill.content_margin_bottom = 3
	t.set_stylebox("grabber_area", "HSlider", fill)
	t.set_stylebox("grabber_area_highlight", "HSlider", fill)
	t.set_stylebox("panel", "PopupMenu", box(PANEL_SOLID, RADIUS_SM, BORDER_STRONG, 6.0))
	t.set_stylebox("panel", "TooltipPanel", box(PANEL_SOLID, RADIUS_SM, BORDER_STRONG, 6.0))
	t.set_stylebox("normal", "RichTextLabel", StyleBoxEmpty.new())
	t.set_color("default_color", "RichTextLabel", TEXT)
	_theme = t
	return t


static func label(text: String, size := 15, color := TEXT) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	return l


## Schaltfläche; kind: "" | "primary" | "danger" | "ghost"
static func button(text: String, on_press: Callable, kind := "") -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_ALL
	match kind:
		"primary":
			b.add_theme_stylebox_override("normal", box(ACCENT.darkened(0.1), RADIUS_SM, ACCENT.lightened(0.2), 9.0))
			b.add_theme_stylebox_override("hover", box(ACCENT, RADIUS_SM, ACCENT.lightened(0.35), 9.0))
		"danger":
			b.add_theme_stylebox_override("normal", box(ERR.darkened(0.55), RADIUS_SM, ERR.darkened(0.1), 9.0))
			b.add_theme_stylebox_override("hover", box(ERR.darkened(0.35), RADIUS_SM, ERR, 9.0))
		"ghost":
			b.add_theme_stylebox_override("normal", box(Color(0, 0, 0, 0), RADIUS_SM, BORDER, 7.0))
	if on_press.is_valid():
		b.pressed.connect(on_press)
	return b


## Tastenkappe (z. B. „E“, „Shift“)
static func kbd(text: String, size := 12) -> PanelContainer:
	var p := PanelContainer.new()
	var s := box(Color(0.16, 0.2, 0.27, 0.95), 4, BORDER_STRONG, 0.0)
	s.content_margin_left = 6
	s.content_margin_right = 6
	s.content_margin_top = 1
	s.content_margin_bottom = 2
	s.border_width_bottom = 2
	p.add_theme_stylebox_override("panel", s)
	p.add_child(label(text, size, TEXT))
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return p


## Wochentag wie src/core/format.ts
const WEEKDAYS := ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]


static func weekday(day: int) -> String:
	return WEEKDAYS[posmod(day - 1, 7)]


static func play_time(seconds: float) -> String:
	var h := int(seconds) / 3600
	var m := (int(seconds) % 3600) / 60
	return "%d Std. %d Min." % [h, m] if h > 0 else "%d Min." % m


## Kilogramm deutsch formatiert (1,25 kg)
static func kg(v: float) -> String:
	return ("%.2f" % v).replace(".", ",").trim_suffix("0") + " kg"


static func xp_for_level(level: int) -> int:
	return 100 * level * level
