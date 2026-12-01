class_name CompanyMenu
extends Control
## G5c · Firmenmenü (Taste Tab) – Port von src/ui/manage/ManageMenu.ts. Die Bereiche (Dashboard, Aufträge, Kunden,
## Mitarbeiter, Finanzen, Inventar, Großhandel, IT-Labor, Wissensdatenbank, Firmenentwicklung, Statistik) sind die
## unveränderten HTML-Ansichten des Hauptspiels: Der Kern führt sie aus (core/uiBridge.ts), Godot zeichnet die
## übersetzten Blöcke mit ViewBlocks und meldet Klicks/Eingaben als Ereignisnummer zurück (core.menuEvent).

signal closed

## Kernaufruf: func(fn: String, args: Array) -> Dictionary (await)
var core: Callable
var section := "dashboard"
var nav: Array = []
var _nav_box: VBoxContainer
var _status: Label
var _content: VBoxContainer
var _scroll: ScrollContainer
var _picks := {}
var _sig := ""
var _busy := false
var _t := 0.0


func _init() -> void:
	name = "Firmenmenue"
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
	win.anchor_left = 0.04
	win.anchor_right = 0.96
	win.anchor_top = 0.05
	win.anchor_bottom = 0.95
	add_child(win)
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 0)
	win.add_child(hb)
	var side := PanelContainer.new()
	side.add_theme_stylebox_override("panel", UiStyle.box(Color("0b1118"), 0, Color(0, 0, 0, 0), 12.0))
	side.custom_minimum_size.x = 230
	hb.add_child(side)
	var sv := VBoxContainer.new()
	sv.add_theme_constant_override("separation", 4)
	side.add_child(sv)
	var head := UiStyle.label("Firmenmenü", 20)
	sv.add_child(head)
	_nav_box = VBoxContainer.new()
	_nav_box.add_theme_constant_override("separation", 3)
	_nav_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sv.add_child(_nav_box)
	_status = UiStyle.label("", 13, UiStyle.MUTED)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	sv.add_child(_status)
	sv.add_child(UiStyle.button("Schließen (Tab / Esc)", func() -> void: close()))
	_scroll = ScrollContainer.new()
	_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	hb.add_child(_scroll)
	var m := MarginContainer.new()
	m.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for side_ in ["left", "right", "top", "bottom"]:
		m.add_theme_constant_override("margin_" + side_, 22)
	_scroll.add_child(m)
	_content = VBoxContainer.new()
	_content.name = "Inhalt"
	_content.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_content.add_theme_constant_override("separation", 10)
	m.add_child(_content)


## Tab schließt (vor der Fokus-Navigation der Oberfläche abfangen)
func _input(e: InputEvent) -> void:
	if visible and e is InputEventKey and e.pressed and not e.echo and e.keycode == KEY_TAB:
		close()
		get_viewport().set_input_as_handled()


func is_open() -> bool:
	return visible


func open(sec := "") -> void:
	visible = true
	await show_section(sec if sec != "" else section, true)


func close() -> void:
	if not visible:
		return
	visible = false
	closed.emit()


func _call(fn: String, args: Array = []) -> Dictionary:
	if not core.is_valid():
		return {"ok": false, "error": "kein Kern"}
	return await core.call(fn, args)


func show_section(sec: String, reset := false) -> void:
	section = sec
	var r := await _call("core.menuRender", [sec])
	_apply(r, reset)


func _apply(r: Dictionary, reset: bool) -> void:
	if not r.get("ok", false) or not r.value is Dictionary:
		_render([{"type": "text", "text": str(r.get("error", "Das Firmenmenü braucht den Spielkern.")), "style": "err"}], reset)
		return
	var v: Dictionary = r.value
	section = str(v.section)
	nav = v.nav
	_status.text = "%s\n%s\n%s" % [v.status.time, v.status.day, v.status.money]
	for c in _nav_box.get_children():
		_nav_box.remove_child(c)
		c.queue_free()
	for n: Dictionary in nav:
		var id := str(n.id)
		var b := UiStyle.button(str(n.label), func() -> void: show_section(id, true), "primary" if n.get("active", false) else "")
		b.name = "Nav_%s" % id
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		_nav_box.add_child(b)
	_render(v.blocks, reset)
	_sig = _state_sig()


func _render(blocks: Array, reset: bool) -> void:
	var keep := _scroll.scroll_vertical
	for c in _content.get_children():
		_content.remove_child(c)
		c.queue_free()
	_picks = {}
	ViewBlocks.render(blocks, _content, _picks, func(a: Dictionary, p: Dictionary) -> void: _event(a, p))
	if reset:
		_scroll.scroll_vertical = 0
	else:
		_scroll.set_deferred("scroll_vertical", keep)


## Klick/Eingabe → Ereignis im Kern (mit den aktuellen Werten aller Formularfelder)
func _event(a: Dictionary, picks: Dictionary) -> void:
	if not a.has("h"):
		return
	# Klicks während eines laufenden Ereignisses nacheinander abarbeiten (nicht verwerfen)
	while _busy:
		await get_tree().process_frame
	_busy = true
	Sfx.play("click", 0.6)
	var forms := {}
	for k in picks:
		forms[str(k)] = picks[k]
	var r := await _call("core.menuEvent", [int(a.h), forms, a.get("value")])
	_busy = false
	_apply(r, false)


## Teil des Spielstands, von dem das Menü abhängt (wie liveKey: grob die Uhrzeit, sonst Inhalte)
func _state_sig() -> String:
	var st: Dictionary = CoreClient.state
	var t: Dictionary = st.get("time", {}) if st.get("time") is Dictionary else {}
	var parts := [section, int(t.get("day", 0)), int(t.get("minute", 0)) / 10 if section == "dashboard" else 0]
	for k in ["company", "tickets", "inventory", "upgrades", "staff", "wholesale", "economy", "expansion", "fleet", "completedMissions", "progress", "builtPcs", "customers", "devices"]:
		parts.append(st.get(k))
	return str(hash(JSON.stringify(parts)))


func _process(delta: float) -> void:
	if not visible or _busy:
		return
	_t -= delta
	if _t > 0.0:
		return
	_t = 0.5
	if section in ["knowledge", "customers", "settings"]:
		return
	var sg := _state_sig()
	if sg != _sig:
		_sig = sg
		var r := await _call("core.menuRender", [section])
		_apply(r, false)
