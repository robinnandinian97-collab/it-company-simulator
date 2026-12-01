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
			var size := {"h3": 21, "h4": 13, "muted": 13, "mono": 13, "note": 14}.get(st, 15) as int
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
				v.add_child(UiStyle.label(str(it.get("value", "")), 20))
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
			var h := HFlowContainer.new()
			h.add_theme_constant_override("h_separation", 8)
			h.add_theme_constant_override("v_separation", 8)
			for a: Dictionary in b.get("items", []):
				var act := a
				var btn := UiStyle.button(str(a.get("label", "")), func() -> void: on_action.call(act, picks), "primary" if a.get("primary", false) else "")
				btn.disabled = bool(a.get("disabled", false))
				btn.set_meta("action", a)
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
		"select":
			var ob := OptionButton.new()
			var nm := str(b.get("name", ""))
			var ids: Array = []
			for o: Dictionary in b.get("options", []):
				ob.add_item(str(o.get("label", "")))
				ids.append(str(o.id))
			if not ids.is_empty():
				var cur := ids.find(str(picks.get(nm, ids[0])))
				ob.select(maxi(0, cur))
				picks[nm] = ids[maxi(0, cur)]
			ob.item_selected.connect(func(i: int) -> void: picks[nm] = ids[i])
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
