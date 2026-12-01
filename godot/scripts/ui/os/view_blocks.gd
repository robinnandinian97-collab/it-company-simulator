class_name ViewBlocks
extends RefCounted
## G5b: Zeichnet Ansichtsmodelle des Kerns (core/osViews.ts) als Godot-Steuerelemente – gemeinsam für NexOS und die
## übrigen Computer-Oberflächen (G5c–e). Blöcke: text (Stil h3/h4/muted/quote/mono/ok/err/note), kpis, rows, list,
## actions, radio, select, progress, pills, icon. Aktionen meldet `on_action(action, picks)`; picks enthält die
## Auswahl der radio/select-Blöcke (Name → ID).

const PILL := {"accent": UiStyle.ACCENT, "ok": UiStyle.OK, "warn": UiStyle.WARN, "err": UiStyle.ERR, "muted": UiStyle.MUTED}


static func render(blocks: Array, into: Container, picks: Dictionary, on_action: Callable) -> void:
	for b: Dictionary in blocks:
		var c := _block(b, picks, on_action)
		if c:
			into.add_child(c)


static func _wrap(l: Label) -> Label:
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return l


static func _block(b: Dictionary, picks: Dictionary, on_action: Callable) -> Control:
	match str(b.get("type", "")):
		"text":
			var st := str(b.get("style", ""))
			var size := {"h2": 26, "h3": 19, "h4": 13, "muted": 13, "mono": 13, "note": 14}.get(st, 15) as int
			var col: Color = {"muted": UiStyle.MUTED, "ok": UiStyle.OK, "err": UiStyle.ERR, "h4": UiStyle.ACCENT}.get(st, UiStyle.TEXT)
			if b.get("color"):
				col = Color(str(b.color))
			var txt := str(b.get("text", ""))
			var l := _wrap(UiStyle.label(txt.to_upper() if st == "h4" else txt, size, col))
			if st == "mono":
				l.add_theme_font_override("font", SystemFont.new())
				(l.get_theme_font("font") as SystemFont).font_names = PackedStringArray(["Consolas", "Courier New", "monospace"])
			if st == "quote" or st == "note" or st == "mono" or st == "err":
				var p := PanelContainer.new()
				var bg := Color(0.231, 0.549, 1.0, 0.08) if st != "err" else Color(1.0, 0.35, 0.32, 0.12)
				if st == "mono":
					bg = Color("0b1016")
				p.add_theme_stylebox_override("panel", UiStyle.box(bg, UiStyle.RADIUS_SM, UiStyle.BORDER, 10.0))
				p.add_child(l)
				return p
			return l
		"kpis":
			var g := GridContainer.new()
			g.columns = 3
			g.add_theme_constant_override("h_separation", 8)
			g.add_theme_constant_override("v_separation", 8)
			for it: Dictionary in b.get("items", []):
				var p := PanelContainer.new()
				p.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				p.add_theme_stylebox_override("panel", UiStyle.box(Color(1, 1, 1, 0.03), UiStyle.RADIUS_SM, UiStyle.BORDER, 10.0))
				var v := VBoxContainer.new()
				v.add_child(UiStyle.label(str(it.get("label", "")), 12, UiStyle.MUTED))
				var tone: Color = {"ok": UiStyle.OK, "warn": UiStyle.WARN, "err": UiStyle.ERR}.get(str(it.get("tone", "")), UiStyle.TEXT)
				v.add_child(UiStyle.label(str(it.get("value", "")), 20, tone))
				if it.get("sub"):
					v.add_child(UiStyle.label(str(it.sub), 12, UiStyle.DIM))
				p.add_child(v)
				g.add_child(p)
			return g
		"rows":
			var v := VBoxContainer.new()
			v.add_theme_constant_override("separation", 4)
			for r: Dictionary in b.get("rows", []):
				var h := HBoxContainer.new()
				var l := _wrap(UiStyle.label(str(r.get("label", "")), 14, UiStyle.MUTED))
				l.size_flags_stretch_ratio = 1.0
				h.add_child(l)
				var col: Color = {"ok": UiStyle.OK, "warn": UiStyle.WARN, "error": UiStyle.ERR, "muted": UiStyle.MUTED}.get(str(r.get("status", "")), UiStyle.TEXT)
				var val := _wrap(UiStyle.label(str(r.get("value", "")), 14, col))
				val.size_flags_stretch_ratio = 1.3
				h.add_child(val)
				v.add_child(h)
			return v
		"list":
			var v := VBoxContainer.new()
			var check := bool(b.get("check", false))
			for it: Dictionary in b.get("items", []):
				var done := bool(it.get("done", false))
				var mark := ("✓ " if done else "○ ") if check else "• "
				v.add_child(_wrap(UiStyle.label(mark + str(it.get("text", "")), 14, UiStyle.OK if done else UiStyle.TEXT)))
			return v
		"pills":
			var h := HFlowContainer.new()
			h.add_theme_constant_override("h_separation", 6)
			for it: Dictionary in b.get("items", []):
				h.add_child(pill(str(it.get("text", "")), str(it.get("style", ""))))
			return h
		"actions":
			var h: Container
			if b.get("vertical", false):
				h = VBoxContainer.new()
				h.add_theme_constant_override("separation", 4)
			else:
				h = HFlowContainer.new()
				h.add_theme_constant_override("h_separation", 8)
				h.add_theme_constant_override("v_separation", 8)
			for a: Dictionary in b.get("items", []):
				var act := a
				var btn := UiStyle.button(str(a.get("label", "")), func() -> void: on_action.call(act, picks), "primary" if a.get("primary", false) or a.get("active", false) else "")
				btn.disabled = bool(a.get("disabled", false))
				btn.set_meta("action", a)
				if b.get("vertical", false):
					btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
				h.add_child(btn)
			return h
		"radio":
			var v := VBoxContainer.new()
			var group := ButtonGroup.new()
			var nm := str(b.get("name", ""))
			for o: Dictionary in b.get("options", []):
				var cb := CheckBox.new()
				cb.text = str(o.get("label", ""))
				cb.button_group = group
				cb.button_pressed = str(picks.get(nm, "")) == str(o.id)
				var oid := str(o.id)
				cb.toggled.connect(func(on: bool) -> void:
					if on:
						picks[nm] = oid)
				v.add_child(cb)
			return v
		"card":
			var p := PanelContainer.new()
			p.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			p.add_theme_stylebox_override("panel", UiStyle.box(Color(1, 1, 1, 0.03), UiStyle.RADIUS, UiStyle.BORDER, 14.0))
			var v := VBoxContainer.new()
			v.add_theme_constant_override("separation", 8)
			p.add_child(v)
			render(b.get("blocks", []), v, picks, on_action)
			return p
		"columns":
			var cols: Array = b.get("cols", [])
			var h := HBoxContainer.new()
			h.add_theme_constant_override("separation", 14)
			for i in cols.size():
				var v := VBoxContainer.new()
				v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				# Liste links schmaler (mg-split/tk-board), sonst gleich breit
				var ratios: Array = b.get("ratios", [])
				v.size_flags_stretch_ratio = float(ratios[i]) if i < ratios.size() else (0.55 if b.get("split", false) and i == 0 else 1.0)
				v.add_theme_constant_override("separation", 8)
				render(cols[i], v, picks, on_action)
				h.add_child(v)
			return h
		"svgmap":
			return _svgmap(b, picks, on_action)
		"timing":
			# Zeitfenster-Minispiel: Spur, grünes Fenster, Läufer (Positionen 0…1)
			var tr := Control.new()
			tr.custom_minimum_size = Vector2(0, 34)
			tr.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var from := float(b.get("from", 0.0))
			var width := float(b.get("width", 0.1))
			var cur := float(b.get("cursor", 0.0))
			tr.draw.connect(func() -> void:
				var w := tr.size.x
				tr.draw_rect(Rect2(0, 6, w, 22), Color("16202c"))
				tr.draw_rect(Rect2(w * from, 6, w * width, 22), Color(UiStyle.OK, 0.55))
				tr.draw_rect(Rect2(w * cur - 2, 0, 4, 34), Color.WHITE))
			tr.name = "Zeitfenster"
			return tr
		"console":
			var out := RichTextLabel.new()
			out.bbcode_enabled = true
			out.scroll_following = true
			out.selection_enabled = true
			out.fit_content = true
			out.custom_minimum_size = Vector2(0, 260)
			var mono := SystemFont.new()
			mono.font_names = PackedStringArray(["Consolas", "Courier New", "monospace"])
			out.add_theme_font_override("normal_font", mono)
			out.add_theme_font_size_override("normal_font_size", 13)
			out.add_theme_stylebox_override("normal", UiStyle.box(Color("0a0e13"), 4, Color("1d2632"), 8.0))
			var cols := {"ok": "#7ee08a", "err": "#ff8a80", "warn": "#ffd27a", "dim": "#6f7d90", "hl": "#9fd0ff", "cmd": "#e6edf5"}
			for l: Dictionary in b.get("lines", []):
				var t := str(l.get("text", "")).replace("[", "[lb]")
				var c := str(l.get("cls", ""))
				out.append_text(("[color=%s]%s[/color]" % [cols[c], t] if cols.has(c) else t) + "\n")
			return out
		"grid":
			var gr := GridContainer.new()
			gr.columns = int(b.get("cols", 2))
			gr.add_theme_constant_override("h_separation", 10)
			gr.add_theme_constant_override("v_separation", 10)
			for it: Array in b.get("items", []):
				var v := VBoxContainer.new()
				v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				render(it, v, picks, on_action)
				gr.add_child(v)
			return gr
		"table":
			var g := GridContainer.new()
			var headers: Array = b.get("headers", [])
			var rows: Array = b.get("rows", [])
			var n := headers.size()
			for r: Array in rows:
				n = maxi(n, r.size())
			if n == 0:
				return null
			g.columns = n
			g.add_theme_constant_override("h_separation", 14)
			g.add_theme_constant_override("v_separation", 5)
			var al: Array = b.get("align", [])
			for i in n:
				var l := UiStyle.label(str(headers[i]) if i < headers.size() else "", 12, UiStyle.MUTED)
				g.add_child(_cell_align(l, i, al))
			for r: Array in rows:
				for i in n:
					var cell: Dictionary = r[i] if i < r.size() and r[i] is Dictionary else {"text": ""}
					var ctl: Control
					if cell.has("action"):
						var act: Dictionary = cell.action
						var btn := UiStyle.button(str(act.get("label", "")), func() -> void: on_action.call(act, picks), "primary" if act.get("primary", false) else "")
						btn.disabled = bool(act.get("disabled", false))
						btn.set_meta("action", act)
						btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
						ctl = btn
					elif cell.has("form"):
						ctl = _block(cell.form, picks, on_action)
					else:
						var col: Color = {"muted": UiStyle.MUTED, "ok": UiStyle.OK, "err": UiStyle.ERR}.get(str(cell.get("style", "")), UiStyle.TEXT)
						var l := UiStyle.label(str(cell.get("text", "")), 14, col)
						l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
						l.custom_minimum_size.x = 60
						ctl = _cell_align(l, i, al)
					ctl.size_flags_horizontal = Control.SIZE_SHRINK_END if ctl is Button else Control.SIZE_EXPAND_FILL
					g.add_child(ctl)
			return g
		"image":
			var img := Image.new()
			if img.load_svg_from_string(str(b.get("svg", "")), 1.0) != OK:
				return null
			var tr := TextureRect.new()
			tr.texture = ImageTexture.create_from_image(img)
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.custom_minimum_size = Vector2(minf(560.0, img.get_width()), minf(560.0, img.get_width()) * img.get_height() / maxf(1.0, img.get_width()))
			_svg_texts(tr, b, float(b.get("w", img.get_width())), float(b.get("hgt", img.get_height())))
			return tr
		"input":
			var nm := str(b.get("name", ""))
			var kind := str(b.get("kind", "text"))
			var live := bool(b.get("live", false))
			if kind == "checkbox" or kind == "radio":
				var cb := CheckBox.new()
				cb.text = str(b.get("label", ""))
				cb.button_pressed = bool(b.get("value", false))
				picks[nm] = cb.button_pressed
				cb.toggled.connect(func(on: bool) -> void:
					picks[nm] = on
					if live:
						on_action.call({"h": int(nm), "value": on}, picks))
				return cb
			if kind == "range" or kind == "number":
				var sb := SpinBox.new()
				sb.min_value = float(b.get("min", 0) if b.get("min") != null else 0)
				sb.max_value = float(b.get("max", 1000000) if b.get("max") != null else 1000000)
				sb.step = float(b.get("step", 1) if b.get("step") != null else 1)
				sb.value = float(b.get("value", 0))
				picks[nm] = str(sb.value)
				sb.value_changed.connect(func(v: float) -> void:
					picks[nm] = str(v)
					if live:
						on_action.call({"h": int(nm), "value": str(v)}, picks))
				return sb
			var le := LineEdit.new()
			le.text = str(b.get("value", ""))
			var initial_text := le.text
			le.placeholder_text = str(b.get("placeholder", ""))
			le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			picks[nm] = le.text
			le.text_changed.connect(func(t: String) -> void: picks[nm] = t)
			# Konsole: nur ein Tastenhandler (Enter führt aus, Feld wird geleert); Formularfeld: Enter übernimmt die Eingabe
			var console := bool(b.get("submit", false)) and not live
			le.text_submitted.connect(func(t: String) -> void:
				if console:
					le.text = ""
					picks[nm] = ""
					on_action.call({"h": int(nm), "value": t, "key": "Enter"}, picks)
				elif live and t != initial_text:
					on_action.call({"h": int(nm), "value": t, "key": "Enter"}, picks))
			if console:
				le.name = "Konsoleneingabe"
				le.grab_focus.call_deferred()
			# Verlassen des Feldes zählt nur mit geänderter Eingabe (beim Neuaufbau verlieren alte Felder den Fokus)
			var initial := le.text
			le.focus_exited.connect(func() -> void:
				if live and is_instance_valid(le) and le.is_inside_tree() and le.text != initial:
					on_action.call({"h": int(nm), "value": le.text}, picks))
			return le
		"select":
			var ob := OptionButton.new()
			var nm := str(b.get("name", ""))
			var ids: Array = []
			for o: Dictionary in b.get("options", []):
				ob.add_item(str(o.get("label", "")))
				ids.append(str(o.id))
			if not ids.is_empty():
				var cur := ids.find(str(picks.get(nm, b.get("value", ids[0]))))
				if b.has("value") and not picks.has(nm):
					cur = ids.find(str(b.value))
				ob.select(maxi(0, cur))
				picks[nm] = ids[maxi(0, cur)]
			var live := bool(b.get("live", false))
			ob.item_selected.connect(func(i: int) -> void:
				picks[nm] = ids[i]
				if live:
					on_action.call({"h": int(nm), "value": ids[i]}, picks))
			return ob
		"progress":
			var pb := ProgressBar.new()
			pb.min_value = 0.0
			pb.max_value = 1.0
			pb.value = float(b.get("value", 0.0))
			pb.show_percentage = false
			pb.custom_minimum_size.y = 8
			return pb
		"icon":
			var path := "res://assets/icons/items/%s.svg" % str(b.get("icon", ""))
			if not ResourceLoader.exists(path):
				return null
			var tr := TextureRect.new()
			tr.texture = load(path)
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			var s := float(b.get("size", 64))
			tr.custom_minimum_size = Vector2(s, s)
			return tr
	return null


static func _cell_align(l: Label, i: int, al: Array) -> Label:
	if i < al.size() and str(al[i]) == "r":
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	return l


static func pill(text: String, style: String) -> PanelContainer:
	var p := PanelContainer.new()
	var col: Color = PILL.get(style, UiStyle.MUTED)
	p.add_theme_stylebox_override("panel", UiStyle.box(Color(col, 0.16), 99, Color(col, 0.4), 3.0))
	var l := UiStyle.label(text, 12, col.lightened(0.25))
	p.add_child(l)
	p.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	return p


## Ergebnis eines Aktionsaufrufs: Text = Fehlermeldung (wie die HTML-Ansichten), sonst ok
static func result_error(r: Dictionary) -> String:
	if not r.get("ok", false):
		return str(r.get("error", "Fehler"))
	var v: Variant = r.get("value")
	if v is String and str(v) != "":
		return str(v)
	if v is Dictionary and v.has("ok") and not v.ok:
		return str(v.get("text", v.get("error", "Nicht möglich")))
	return ""


## Interaktive SVG-Fläche (Netzwerklabor): Bild + Trefferflächen; Drücken auf ein Gerät/Kabel bzw. die freie Fläche,
## Ziehen meldet am Ende die Zielposition (pointermove) und das Loslassen (pointerup) – Koordinaten im SVG-Raum
static func _svgmap(b: Dictionary, picks: Dictionary, on_action: Callable) -> Control:
	var img := Image.new()
	if img.load_svg_from_string(str(b.get("svg", "")), 1.0) != OK:
		return null
	var tr := TextureRect.new()
	tr.name = "Arbeitsflaeche"
	tr.texture = ImageTexture.create_from_image(img)
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tr.custom_minimum_size = Vector2(0, 640)
	tr.mouse_filter = Control.MOUSE_FILTER_STOP
	tr.set_meta("svgmap", b)
	var w := float(b.get("w", img.get_width()))
	var hh := float(b.get("hgt", img.get_height()))
	_svg_texts(tr, b, w, hh)
	var regions: Array = b.get("regions", [])
	var root := int(b.get("root", 0))
	var st := {"down": false, "from": Vector2.ZERO}
	var to_svg := func(p: Vector2) -> Vector2:
		var sc := minf(tr.size.x / w, tr.size.y / hh)
		var off := (tr.size - Vector2(w, hh) * sc) / 2.0
		return (p - off) / maxf(sc, 0.0001)
	tr.gui_input.connect(func(e: InputEvent) -> void:
		if not (e is InputEventMouseButton) or e.button_index != MOUSE_BUTTON_LEFT:
			if e is InputEventMouseMotion and st.down:
				tr.accept_event()
			return
		var p: Vector2 = to_svg.call(e.position)
		if e.pressed:
			st.down = true
			st.from = e.position
			var hit := root
			for i in range(regions.size() - 1, -1, -1):
				var r: Dictionary = regions[i]
				if Rect2(float(r.x), float(r.y), float(r.w), float(r.hgt)).has_point(p):
					hit = int(r.h)
					break
			on_action.call({"h": hit, "pointer": "pointerdown", "x": p.x, "y": p.y}, picks)
		elif st.down:
			st.down = false
			if (e.position - st.from).length() > 4.0:
				on_action.call({"h": root, "pointer": "pointermove", "x": p.x, "y": p.y}, picks)
			on_action.call({"h": root, "pointer": "pointerup", "x": p.x, "y": p.y}, picks)
		tr.accept_event())
	return tr


## Texte eines SVG-Bildes (Godot zeichnet <text> im SVG nicht) über das Bild zeichnen – gleiche Skalierung wie
## STRETCH_KEEP_ASPECT_CENTERED
static func _svg_texts(tr: TextureRect, b: Dictionary, w: float, hh: float) -> void:
	var texts: Array = b.get("texts", [])
	if texts.is_empty() or w <= 0.0 or hh <= 0.0:
		return
	tr.draw.connect(func() -> void:
		var sc := minf(tr.size.x / w, tr.size.y / hh)
		var off := (tr.size - Vector2(w, hh) * sc) / 2.0
		var font: Font = ThemeDB.fallback_font
		for t: Dictionary in texts:
			var fs := maxi(8, int(round(float(t.get("size", 12)) * sc)))
			var s := str(t.t)
			var tw := font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
			var p := off + Vector2(float(t.x), float(t.y)) * sc
			match str(t.get("anchor", "start")):
				"middle": p.x -= tw / 2.0
				"end": p.x -= tw
			var col := Color(str(t.get("fill", "#c4cfdc"))) if str(t.get("fill", "")).begins_with("#") else Color("c4cfdc")
			tr.draw_string(font, p, s, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, col))
