class_name NexOS
extends Control
## G5b · „NexOS“ – Betriebssystem des Arbeitsplatz-PCs (Port von src/ui/os/ComputerOS.ts und den Apps).
## Fenster-Manager mit verschiebbaren Fenstern, Taskleiste, Desktop-Symbolen (mit Zählern) und Anmeldebildschirm.
## Inhalte kommen als Ansichtsmodelle aus dem Kern (core/osViews.ts) und werden mit ViewBlocks gezeichnet;
## Aktionen rufen dieselben Systemfunktionen wie die HTML-Oberfläche auf.

signal closed

## Kernaufruf: func(fn: String, args: Array) -> Dictionary (await)
var core: Callable
## Meldung an das Spiel (Titel, Text, Art)
var toast: Callable
## Werkzeugfenster öffnen (Art, Argumente) – Server-Manager
var open_tool: Callable
var logged_in := false
var windows := {}           ## App-ID → {panel, content, task, ui}
var apps: Array = []        ## aus core.osDesktop
var _bezel: PanelContainer
var _screen: Control
var _desktop: GridContainer
var _layer: Control
var _taskapps: HBoxContainer
var _clock: Label
var _login: PanelContainer
var _icons := {}            ## App-ID → Label (Zähler)
var _z := 10
var _dirty := false
var _refresh_t := 0.0
var _remote_pending := ""
var _notes_dirty := -1.0


func _init() -> void:
	name = "NexOS"
	visible = false
	mouse_filter = Control.MOUSE_FILTER_STOP
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var shade := ColorRect.new()
	shade.color = Color(0, 0, 0, 0.72)
	shade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(shade)
	_bezel = PanelContainer.new()
	_bezel.add_theme_stylebox_override("panel", UiStyle.box(Color("15191f"), 14, Color("2a3038"), 14.0, 2))
	_bezel.set_anchors_preset(Control.PRESET_FULL_RECT)
	_bezel.anchor_left = 0.05
	_bezel.anchor_right = 0.95
	_bezel.anchor_top = 0.05
	_bezel.anchor_bottom = 0.95
	add_child(_bezel)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 0)
	_bezel.add_child(col)
	_screen = Control.new()
	_screen.clip_contents = true
	_screen.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(_screen)
	var wall := ColorRect.new()
	wall.color = Color("123052")
	wall.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_screen.add_child(wall)
	_desktop = GridContainer.new()
	_desktop.columns = 1
	_desktop.position = Vector2(18, 18)
	_desktop.add_theme_constant_override("v_separation", 10)
	_screen.add_child(_desktop)
	var hint := UiStyle.label("Klick öffnet eine App · Esc meldet ab", 12, Color(1, 1, 1, 0.45))
	hint.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	hint.position -= Vector2(260, 30)
	_screen.add_child(hint)
	_layer = Control.new()
	_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_screen.add_child(_layer)
	# Taskleiste
	var bar := PanelContainer.new()
	bar.add_theme_stylebox_override("panel", UiStyle.box(Color("0c1118"), 0, Color("1d2632"), 6.0))
	col.add_child(bar)
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 6)
	bar.add_child(hb)
	var start := UiStyle.label(" N ", 18, UiStyle.ACCENT)
	hb.add_child(start)
	_taskapps = HBoxContainer.new()
	_taskapps.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hb.add_child(_taskapps)
	_clock = UiStyle.label("", 13)
	hb.add_child(_clock)
	hb.add_child(UiStyle.button("Abmelden (Esc)", func() -> void: close()))
	var brand := UiStyle.label("NEXUS", 11, Color(1, 1, 1, 0.3))
	brand.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	col.add_child(brand)


func is_open() -> bool:
	return visible


func open() -> void:
	visible = true
	await _load_desktop()
	if not logged_in:
		_show_login()


func close() -> void:
	if not visible:
		return
	# Fenster bleiben offen (wie bei einer gesperrten Sitzung)
	visible = false
	closed.emit()


## Neues Spiel / Laden: alles zurücksetzen
func reset() -> void:
	for id in windows.keys():
		close_app(id)
	logged_in = false


func _call(fn: String, args: Array = []) -> Dictionary:
	if not core.is_valid():
		return {"ok": false, "error": "kein Kern"}
	return await core.call(fn, args)


func _load_desktop() -> void:
	var r := await _call("core.osDesktop")
	if not r.get("ok", false) or not r.value is Dictionary:
		return
	var d: Dictionary = r.value
	_clock.text = "%s · %s" % [d.clock, d.day]
	if apps.is_empty() or apps.size() != (d.apps as Array).size():
		apps = d.apps
		for c in _desktop.get_children():
			c.queue_free()
		_icons.clear()
		for a: Dictionary in apps:
			var id := str(a.id)
			var b := Button.new()
			b.text = "  %s" % a.title
			b.alignment = HORIZONTAL_ALIGNMENT_LEFT
			b.custom_minimum_size = Vector2(210, 34)
			b.add_theme_stylebox_override("normal", UiStyle.box(Color(1, 1, 1, 0.06), UiStyle.RADIUS_SM, Color(1, 1, 1, 0.08), 6.0))
			b.add_theme_stylebox_override("hover", UiStyle.box(Color(1, 1, 1, 0.14), UiStyle.RADIUS_SM, Color(1, 1, 1, 0.2), 6.0))
			b.pressed.connect(func() -> void: open_app(id))
			b.name = "App_%s" % id
			var badge := UiStyle.label("", 12, Color.WHITE)
			badge.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
			badge.position.x -= 30
			b.add_child(badge)
			_desktop.add_child(b)
			_icons[id] = badge
	apps = d.apps
	for a: Dictionary in apps:
		var badge: Label = _icons.get(str(a.id))
		if badge:
			var n := int(a.badge)
			badge.text = "● %d" % n if n > 0 else ""
			badge.add_theme_color_override("font_color", UiStyle.ERR if n > 0 else Color.WHITE)


func badge_of(id: String) -> int:
	for a: Dictionary in apps:
		if str(a.id) == id:
			return int(a.badge)
	return 0


func _show_login() -> void:
	if _login:
		return
	_login = PanelContainer.new()
	_login.add_theme_stylebox_override("panel", UiStyle.box(Color(0.03, 0.06, 0.1, 0.92), 0, Color(0, 0, 0, 0), 0.0))
	_login.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var cc := CenterContainer.new()
	_login.add_child(cc)
	var v := VBoxContainer.new()
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_theme_constant_override("separation", 8)
	cc.add_child(v)
	for t in [["C", 46, UiStyle.ACCENT], ["Chef", 22, UiStyle.TEXT], ["NEXUS\\chef · WS-01", 13, UiStyle.MUTED]]:
		var l := UiStyle.label(t[0], t[1], t[2])
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(l)
	var btn := UiStyle.button("Anmelden", func() -> void: login(), "primary")
	btn.name = "Anmelden"
	v.add_child(btn)
	var when := UiStyle.label("", 12, UiStyle.MUTED)
	when.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(when)
	_screen.add_child(_login)
	btn.grab_focus.call_deferred()
	var d := await _call("core.osDesktop")
	if is_instance_valid(when) and d.get("value") is Dictionary:
		when.text = str(d.value.get("login", ""))


func login() -> void:
	if _login:
		_login.queue_free()
		_login = null
	logged_in = true
	Sfx.play("startup")
	var r := await _call("core.osLogin")
	var unread := int(r.get("value", {}).get("unread", 0)) if r.get("value") is Dictionary else 0
	if unread > 0 and toast.is_valid():
		toast.call("NexOS", "Sie haben %d ungelesene Nachrichten." % unread, "info")


# ------------------------------------------------------------------ Fenster

func open_app(id: String) -> void:
	if windows.has(id):
		var w: Dictionary = windows[id]
		(w.panel as Control).visible = true
		_focus(id)
		return
	var app: Dictionary = {}
	for a: Dictionary in apps:
		if str(a.id) == id:
			app = a
	if app.is_empty():
		return
	Sfx.play("click")
	var panel := PanelContainer.new()
	panel.name = "Fenster_%s" % id
	panel.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID, UiStyle.RADIUS_SM, UiStyle.BORDER_STRONG, 0.0))
	var area := _screen.size if _screen.size.x > 10 else get_viewport_rect().size * 0.85
	var w := minf(float(app.width), area.x - 260)
	var h := minf(float(app.height), area.y - 40)
	var off := (windows.size() % 5) * 28.0
	panel.position = Vector2(maxf(240.0, (area.x - w) / 2.0 + 60 + off), maxf(10.0, (area.y - h) / 2.0 - 20 + off))
	panel.size = Vector2(w, h)
	panel.custom_minimum_size = Vector2(w, h)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 0)
	panel.add_child(v)
	var title := PanelContainer.new()
	title.add_theme_stylebox_override("panel", UiStyle.box(Color("1a2330"), 0, Color(0, 0, 0, 0), 6.0))
	var th := HBoxContainer.new()
	title.add_child(th)
	var tl := UiStyle.label(str(app.title), 14)
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	th.add_child(tl)
	th.add_child(UiStyle.button("—", func() -> void: panel.visible = false))
	th.add_child(UiStyle.button("✕", func() -> void: close_app(id)))
	v.add_child(title)
	var content := MarginContainer.new()
	content.size_flags_vertical = Control.SIZE_EXPAND_FILL
	for side in ["left", "right", "top", "bottom"]:
		content.add_theme_constant_override("margin_" + side, 12)
	v.add_child(content)
	_layer.add_child(panel)
	_drag(panel, title)
	panel.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.pressed:
			_focus(id))
	var task := UiStyle.button(str(app.title), func() -> void:
		panel.visible = true
		_focus(id))
	_taskapps.add_child(task)
	windows[id] = {"panel": panel, "content": content, "task": task, "ui": {}, "app": app}
	_focus(id)
	await draw(id)


func close_app(id: String) -> void:
	if not windows.has(id):
		return
	var w: Dictionary = windows[id]
	if id == "notes":
		_save_notes(w)
	(w.panel as Node).queue_free()
	(w.task as Node).queue_free()
	windows.erase(id)


func _focus(id: String) -> void:
	var w: Dictionary = windows[id]
	_z += 1
	(w.panel as Control).move_to_front()
	for k in windows:
		(windows[k].task as Button).add_theme_color_override("font_color", UiStyle.ACCENT if k == id else UiStyle.TEXT)


func _drag(panel: Control, handle: Control) -> void:
	var state := {"on": false, "from": Vector2.ZERO, "start": Vector2.ZERO}
	handle.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			state.on = e.pressed
			state.from = e.global_position
			state.start = panel.position
		elif e is InputEventMouseMotion and state.on:
			var p: Vector2 = state.start + (e.global_position - state.from)
			p.x = clampf(p.x, -panel.size.x + 80, _screen.size.x - 80)
			p.y = clampf(p.y, 0, _screen.size.y - 30)
			panel.position = p)


func _process(delta: float) -> void:
	if _notes_dirty >= 0.0:
		_notes_dirty -= delta
		if _notes_dirty < 0.0 and windows.has("notes"):
			_save_notes(windows.notes)
	if not visible:
		return
	_refresh_t -= delta
	if _dirty and _refresh_t <= 0.0:
		_dirty = false
		_refresh_t = 0.4
		# Nur neu zeichnen, was sich inhaltlich geändert hat (Patches enthalten immer den ganzen Zustand – wie die
		# Abonnements der HTML-Apps, die nur auf ihre Teilbereiche schauen)
		var st: Dictionary = CoreClient.state
		var desk := _sig(st, "desktop")
		if desk != _sigs.get("desktop", ""):
			_sigs.desktop = desk
			await _load_desktop()
		for id in windows.keys():
			if not windows.has(id) or not id in ["mail", "tickets", "company", "servers", "datenanalyse", "remote"]:
				continue
			var sg := _sig(st, id)
			if sg != _sigs.get(id, ""):
				_sigs[id] = sg
				await draw(id)


var _sigs := {}


## Teilbereiche des Spielstands, von denen eine App abhängt (wie die Abonnements in src/ui/os)
static func _sig(st: Dictionary, id: String) -> String:
	var t: Dictionary = st.get("time", {}) if st.get("time") is Dictionary else {}
	var parts: Array = []
	match id:
		"mail":
			parts = [st.get("inbox"), st.get("readMails")]
		"tickets", "remote":
			parts = [st.get("tickets"), st.get("company", {}).get("employees") if st.get("company") is Dictionary else null, int(t.get("minute", 0)) / 5]
		"company":
			var c: Dictionary = st.get("company", {}) if st.get("company") is Dictionary else {}
			parts = [c.get("money"), c.get("xp"), c.get("reputation"), t.get("minute"), st.get("completedMissions")]
		"servers":
			parts = [st.get("srv")]
		"datenanalyse":
			parts = [st.get("playerInv"), st.get("homes")]
		"desktop":
			parts = [st.get("inbox"), st.get("readMails"), st.get("tickets"), st.get("playerInv"), st.get("srv"), t.get("minute")]
	return str(hash(JSON.stringify(parts)))


## Spielstand geändert → offene Fenster neu zeichnen (gebündelt)
func state_changed() -> void:
	_dirty = true


func _clear(c: Node) -> void:
	for ch in c.get_children():
		c.remove_child(ch)
		ch.queue_free()


# ------------------------------------------------------------------ Apps

func draw(id: String) -> void:
	if not windows.has(id):
		return
	var w: Dictionary = windows[id]
	match id:
		"mail":
			var r := await _call("core.osMail", [w.ui.get("selected", "")])
			if r.get("ok", false):
				_split(w, r.value.list, r.value.detail, "", func(sel: String) -> void:
					w.ui.selected = sel
					await _call("store.markMailRead", [sel])
					draw("mail"))
		"tickets":
			var r := await _call("core.osTickets", [{"selected": w.ui.get("selected"), "filter": w.ui.get("filter", "aktiv"), "help": w.ui.get("help", {})}, "os"])
			if r.get("ok", false):
				w.ui.selected = r.value.selected
				_split(w, r.value.list, r.value.detail, str(r.value.empty), func(sel: String) -> void:
					w.ui.selected = sel
					w.ui.erase("message")
					draw("tickets"), r.value.tabs, func(f: String) -> void:
					w.ui.filter = f
					w.ui.selected = null
					draw("tickets"))
		"company":
			var r := await _call("core.osCompany")
			if r.get("ok", false):
				_blocks(w, r.value)
		"servers":
			var r := await _call("core.osServers")
			if r.get("ok", false):
				_blocks(w, r.value)
		"knowledge":
			var r := await _call("core.osKnowledge", [w.ui.get("selected", "")])
			if r.get("ok", false):
				_split(w, r.value.list, r.value.detail, "", func(sel: String) -> void:
					w.ui.selected = sel
					draw("knowledge"))
		"notes":
			if (w.content as Node).get_child_count() == 0:
				var te := TextEdit.new()
				te.name = "Notizen"
				te.placeholder_text = "Notizen werden automatisch gespeichert …"
				te.text = str(CoreClient.state.get("notes", ""))
				te.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
				te.text_changed.connect(func() -> void: _notes_dirty = 0.3)
				w.content.add_child(te)
				te.grab_focus.call_deferred()
		"datenanalyse":
			var running := {}
			var now := Time.get_ticks_msec()
			for uid in w.ui.get("running", {}):
				var run: Array = w.ui.running[uid]
				running[uid] = clampf(float(now - int(run[0])) / (float(run[1]) * 1000.0), 0.0, 1.0)
			var r := await _call("core.osData", [w.ui.get("selected", ""), running])
			if r.get("ok", false):
				w.ui.selected = r.value.selected
				_split(w, r.value.list, r.value.detail, str(r.value.empty), func(sel: String) -> void:
					w.ui.selected = sel
					w.ui.erase("message")
					draw("datenanalyse"))
		"terminal":
			if (w.content as Node).get_child_count() == 0:
				_terminal(w, "C:\\Users\\chef> ", func(cmd: String) -> void: await _run_terminal(w, cmd))
				_print(w, "NexOS Terminal [Version 11.0.26100]")
				_print(w, "Geben Sie \"help\" ein, um alle Befehle anzuzeigen.", "dim")
				_print(w, "")
		"remote":
			await _draw_remote(w)


func _save_notes(w: Dictionary) -> void:
	var te := (w.content as Node).get_node_or_null("Notizen") as TextEdit
	if te:
		_call("store.setNotes", [te.text])


## Blöcke in einer Bildlaufleiste
func _blocks(w: Dictionary, blocks: Array) -> void:
	_clear(w.content)
	var sc := ScrollContainer.new()
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.add_theme_constant_override("separation", 8)
	sc.add_child(v)
	w.content.add_child(sc)
	var picks: Dictionary = w.ui.get_or_add("picks", {})
	ViewBlocks.render(blocks, v, picks, func(a: Dictionary, p: Dictionary) -> void: _action(w, a, p))


## Liste links (optional mit Reitern), Details rechts
func _split(w: Dictionary, list: Array, detail: Array, empty: String, on_pick: Callable, tabs: Array = [], on_tab: Callable = Callable()) -> void:
	_clear(w.content)
	var hs := HBoxContainer.new()
	hs.add_theme_constant_override("separation", 12)
	w.content.add_child(hs)
	var left := VBoxContainer.new()
	left.custom_minimum_size.x = 270
	hs.add_child(left)
	if not tabs.is_empty():
		var tb := HBoxContainer.new()
		for t: Dictionary in tabs:
			var tid := str(t.id)
			var b := UiStyle.button(str(t.label), func() -> void: on_tab.call(tid), "primary" if t.get("active", false) else "")
			tb.add_child(b)
		left.add_child(tb)
	var ls := ScrollContainer.new()
	ls.size_flags_vertical = Control.SIZE_EXPAND_FILL
	ls.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	left.add_child(ls)
	var lv := VBoxContainer.new()
	lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ls.add_child(lv)
	if list.is_empty() and empty != "":
		lv.add_child(ViewBlocks._wrap(UiStyle.label(empty, 13, UiStyle.MUTED)))
	for it: Dictionary in list:
		var iid := str(it.id)
		var b := Button.new()
		b.name = "Eintrag_%s" % iid.validate_node_name()
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.clip_text = true
		var lines: Array = [("● " if it.get("unread", false) else "") + str(it.get("title", ""))]
		if it.get("sub"):
			lines.append(str(it.sub))
		if it.get("meta"):
			lines.append(str(it.meta))
		if it.get("pill"):
			lines[0] = "%s   [%s]" % [lines[0], it.pill.text]
		b.text = "\n".join(lines)
		b.custom_minimum_size.y = 22 * lines.size() + 10
		var active := bool(it.get("active", false))
		b.add_theme_stylebox_override("normal", UiStyle.box(UiStyle.ACCENT_SOFT if active else Color(1, 1, 1, 0.03), UiStyle.RADIUS_SM, UiStyle.ACCENT if active else UiStyle.BORDER, 8.0))
		b.pressed.connect(func() -> void: on_pick.call(iid))
		lv.add_child(b)
	var rs := ScrollContainer.new()
	rs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rs.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	hs.add_child(rs)
	var rv := VBoxContainer.new()
	rv.name = "Detail"
	rv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rv.add_theme_constant_override("separation", 8)
	rs.add_child(rv)
	if w.ui.get("message"):
		var m: Dictionary = w.ui.message
		rv.add_child(ViewBlocks._block({"type": "text", "text": m.text, "style": "err" if m.kind == "error" else "note"}, {}, Callable()))
	var picks: Dictionary = w.ui.get_or_add("picks", {})
	ViewBlocks.render(detail, rv, picks, func(a: Dictionary, p: Dictionary) -> void: _action(w, a, p))


## Aktion aus einem Ansichtsmodell: Kernfunktion (Fehlertext anzeigen) oder Oberflächenaktion
func _action(w: Dictionary, a: Dictionary, picks: Dictionary) -> void:
	var id := ""
	for k in windows:
		if windows[k] == w:
			id = k
	if a.get("ui"):
		var u := str(a.ui)
		if u.begins_with("remote:"):
			_remote_pending = u.substr(7)
			if windows.has("remote"):
				open_app("remote")
				await _draw_remote(windows.remote)
			else:
				await open_app("remote")
		elif u.begins_with("server:"):
			if open_tool.is_valid():
				open_tool.call("server", [u.substr(7)])
		elif u.begins_with("analyze:"):
			var parts := u.split(":")
			(w.ui.get_or_add("running", {}) as Dictionary)[parts[1]] = [Time.get_ticks_msec(), float(parts[2])]
			draw(id)
			_analyze(w, parts[1], float(parts[2]))
		return
	var args: Array = (a.get("args", []) as Array).duplicate()
	if a.get("with"):
		var pick: Variant = picks.get(str(a.with))
		if pick == null or str(pick) == "":
			if a.get("need"):
				w.ui.message = {"kind": "error", "text": str(a.need)}
				draw(id)
				return
		else:
			args.append(pick)
	if str(a.get("fn", "")) == "tickets/tickets.setHelpUsed":
		(w.ui.get_or_add("help", {}) as Dictionary)[str(args[0])] = int(args[1])
	var r := await _call(str(a.fn), args)
	var err := ViewBlocks.result_error(r)
	if err != "":
		w.ui.message = {"kind": "error", "text": err}
	elif a.get("ok"):
		w.ui.message = {"kind": "ok", "text": str(a.ok)}
	else:
		w.ui.erase("message")
	await draw(id)


func _analyze(w: Dictionary, uid: String, secs: float) -> void:
	var end := Time.get_ticks_msec() + int(secs * 1000.0)
	while Time.get_ticks_msec() < end and windows.has("datenanalyse"):
		await get_tree().create_timer(0.25).timeout
		if windows.has("datenanalyse"):
			draw("datenanalyse")
	(w.ui.get("running", {}) as Dictionary).erase(uid)
	var r := await _call("residential/dataCarrier.analyzeCarrier", [uid])
	var err := ViewBlocks.result_error(r)
	if err != "":
		w.ui.message = {"kind": "error", "text": err}
	if windows.has("datenanalyse"):
		draw("datenanalyse")


# ------------------------------------------------------------------ Terminals (Arbeitsplatz, Fernwartung)

func _terminal(w: Dictionary, prompt: String, on_enter: Callable, into: Control = null) -> void:
	var v := VBoxContainer.new()
	v.name = "Terminal"
	v.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var bg := PanelContainer.new()
	bg.size_flags_vertical = Control.SIZE_EXPAND_FILL
	bg.add_theme_stylebox_override("panel", UiStyle.box(Color("0a0e13"), 4, Color("1d2632"), 8.0))
	v.add_child(bg)
	var out := RichTextLabel.new()
	out.name = "Ausgabe"
	out.scroll_following = true
	out.bbcode_enabled = true
	out.selection_enabled = true
	var mono := SystemFont.new()
	mono.font_names = PackedStringArray(["Consolas", "Courier New", "monospace"])
	out.add_theme_font_override("normal_font", mono)
	out.add_theme_font_size_override("normal_font_size", 14)
	bg.add_child(out)
	var line := HBoxContainer.new()
	var pl := UiStyle.label(prompt, 14, UiStyle.OK)
	pl.name = "Prompt"
	pl.add_theme_font_override("font", mono)
	line.add_child(pl)
	var input := LineEdit.new()
	input.name = "Eingabe"
	input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	input.add_theme_font_override("font", mono)
	var hist: Array = []
	var idx := {"i": -1, "busy": false}
	input.text_submitted.connect(func(cmd: String) -> void:
		if idx.busy:
			return
		input.text = ""
		idx.i = -1
		_print(w, "%s%s" % [pl.text, cmd], "cmd")
		if cmd.strip_edges() != "":
			hist.append(cmd)
		idx.busy = true
		await on_enter.call(cmd)
		idx.busy = false
		if is_instance_valid(input):
			input.grab_focus())
	input.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventKey and e.pressed:
			if e.unicode > 0:
				Sfx.play("typing", 0.6)
			if e.keycode == KEY_UP and not hist.is_empty():
				idx.i = mini(hist.size() - 1, idx.i + 1)
				input.text = hist[hist.size() - 1 - idx.i]
				input.accept_event()
			elif e.keycode == KEY_DOWN:
				idx.i = maxi(-1, idx.i - 1)
				input.text = hist[hist.size() - 1 - idx.i] if idx.i >= 0 else ""
				input.accept_event())
	line.add_child(input)
	v.add_child(line)
	(into if into else w.content).add_child(v)
	w.out = out
	w.input = input
	w.prompt = pl
	input.grab_focus.call_deferred()


const TERM_COLOR := {"ok": "#7ee08a", "err": "#ff8a80", "warn": "#ffd27a", "dim": "#6f7d90", "hl": "#9fd0ff", "cmd": "#e6edf5"}


func _print(w: Dictionary, text: String, cls := "") -> void:
	var out: RichTextLabel = w.get("out")
	if out == null or not is_instance_valid(out):
		return
	var t := text.replace("[", "[lb]")
	if TERM_COLOR.has(cls):
		t = "[color=%s]%s[/color]" % [TERM_COLOR[cls], t]
	out.append_text(t + "\n")
	if out.get_line_count() > 400:
		out.remove_paragraph(0)


func _play_lines(w: Dictionary, lines: Array) -> void:
	for l: Dictionary in lines:
		var d := float(l.get("delay", 0))
		if d > 0.0:
			await get_tree().create_timer(d / 1000.0).timeout
		_print(w, str(l.get("text", "")), str(l.get("cls", "")))


func _run_terminal(w: Dictionary, cmd: String) -> void:
	var r := await _call("core.osTerminal", [cmd])
	if not r.get("ok", false):
		_print(w, str(r.get("error", "Fehler")), "err")
		return
	if r.value.get("clear", false):
		(w.out as RichTextLabel).clear()
	await _play_lines(w, r.value.lines)
	if r.value.get("close", false):
		close_app("terminal")
		return
	_print(w, "")


func _draw_remote(w: Dictionary) -> void:
	# Verbindungswunsch sofort übernehmen – sonst bauen zwei gleichzeitige Zeichendurchgänge die Sitzung doppelt auf
	var connect_id := _remote_pending
	_remote_pending = ""
	if connect_id != "":
		w.ui.current = connect_id
	var r := await _call("core.osRemote", [w.ui.get("current", "")])
	if not r.get("ok", false):
		return
	var v: Dictionary = r.value
	if (w.content as Node).get_child_count() == 0:
		var hs := HBoxContainer.new()
		hs.add_theme_constant_override("separation", 12)
		w.content.add_child(hs)
		var side := VBoxContainer.new()
		side.name = "Faelle"
		side.custom_minimum_size.x = 250
		hs.add_child(side)
		var main := VBoxContainer.new()
		main.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		hs.add_child(main)
		var status := UiStyle.label("Nicht verbunden", 13, UiStyle.MUTED)
		status.name = "Status"
		main.add_child(status)
		w.status = status
		_terminal(w, "", func(cmd: String) -> void: await _run_remote(w, cmd), main)
		w.side = side
	var side: VBoxContainer = w.side
	_clear(side)
	side.add_child(UiStyle.label("AKTIVE FERNWARTUNGSFÄLLE", 12, UiStyle.ACCENT))
	if (v.list as Array).is_empty():
		side.add_child(ViewBlocks._wrap(UiStyle.label(str(v.empty), 13, UiStyle.MUTED)))
	for it: Dictionary in v.list:
		var iid := str(it.id)
		var b := Button.new()
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.text = "%s\n%s\n%s" % [it.title, it.sub, it.meta]
		b.clip_text = true
		b.custom_minimum_size.y = 74
		b.pressed.connect(func() -> void:
			_remote_pending = iid
			_draw_remote(w))
		side.add_child(b)
	var st: Variant = v.get("status")
	(w.status as Label).text = ("%s · %s%s" % [st.host, st.text, "   ✓ Problem behoben" if st.solved else ""]) if st is Dictionary else "Nicht verbunden"
	(w.input as LineEdit).get_parent().visible = st is Dictionary
	if connect_id != "":
		var c := await _call("core.osRemoteConnect", [connect_id])
		if c.get("ok", false):
			(w.out as RichTextLabel).clear()
			(w.prompt as Label).text = str(c.value.prompt)
			await _play_lines(w, c.value.lines)
		await _draw_remote(w)


func _run_remote(w: Dictionary, cmd: String) -> void:
	if cmd.strip_edges().to_lower() == "cls":
		(w.out as RichTextLabel).clear()
		return
	var r := await _call("core.osRemoteRun", [w.ui.get("current", ""), cmd])
	if not r.get("ok", false):
		_print(w, str(r.get("error", "Fehler")), "err")
		return
	await _play_lines(w, r.value.lines)
	_print(w, "")
	if r.value.get("disconnect", false):
		w.ui.erase("current")
	await _draw_remote(w)
