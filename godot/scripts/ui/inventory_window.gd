class_name InventoryWindow
extends Control
## Inventarfenster (Taste I, G5a) nach src/ui/inventory/InventoryUI.ts:
##   Kopf      Titel, Last/Tragfähigkeit mit Balken, Tasche, Sortieren, Schließen
##   links     Kategorien mit Anzahl
##   Mitte     Raster (30 Plätze) – Ziehen verschiebt, Doppelklick benutzt; darunter Schnellzugriff 1–5
##             (Gegenstand hineinziehen, Rechtsklick leert)
##   rechts    Details: Icon, Name, Seltenheit, Beschreibung, Status, Menge/Gewicht/Zustand/Verkauf, Aktionen
## Alle Regeln liegen im Kern (src/systems/inventory/inventory.ts) – das Fenster ruft nur dessen Aktionen auf.

signal closed
signal map_requested

const CELL := Vector2(74, 74)
const ICON_DIR := "res://assets/icons/items/"

var items_data: Dictionary = {}      ## items.json
var core_call: Callable              ## world_main.core_call
var drop_pose: Callable              ## → {x, y, z, ry}
var filter := "alle"
var selected := ""
var _icons := {}
var _root: PanelContainer
var _weight_text: Label
var _weight_bar: ColorRect
var _weight_back: ColorRect
var _weight_ratio := 0.0
var _bag_text: Label
var _tabs: VBoxContainer
var _grid: GridContainer
var _hotbar: HBoxContainer
var _details: VBoxContainer
var _cap := 6.0
var _detail_req := 0
var _last_inv := ""


## Zelle mit Ziehen/Ablegen (Godot-Drag-&-Drop)
class Cell extends PanelContainer:
	var drag_data: Variant = null
	var on_drop: Callable
	var on_click: Callable
	var on_double: Callable
	var on_right: Callable

	func _get_drag_data(_at: Vector2) -> Variant:
		if drag_data == null:
			return null
		var preview := duplicate(0) as Control
		preview.modulate.a = 0.8
		set_drag_preview(preview)
		return drag_data

	func _can_drop_data(_at: Vector2, data: Variant) -> bool:
		return on_drop.is_valid() and data is Dictionary

	func _drop_data(_at: Vector2, data: Variant) -> void:
		on_drop.call(data)

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseButton and event.pressed:
			var mb := event as InputEventMouseButton
			if mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.double_click and on_double.is_valid():
					on_double.call()
				elif on_click.is_valid():
					on_click.call()
			elif mb.button_index == MOUSE_BUTTON_RIGHT and on_right.is_valid():
				on_right.call()
				accept_event()


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyle.theme()
	mouse_filter = Control.MOUSE_FILTER_STOP
	var dim := ColorRect.new()
	dim.color = Color(0.02, 0.03, 0.05, 0.55)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	dim.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
			close())
	add_child(dim)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)
	_root = PanelContainer.new()
	_root.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID.lerp(UiStyle.PANEL, 0.25), 14, UiStyle.BORDER_STRONG, 18.0))
	center.add_child(_root)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	_root.add_child(v)
	v.add_child(_head())
	var main := HBoxContainer.new()
	main.add_theme_constant_override("separation", 16)
	v.add_child(main)
	_tabs = VBoxContainer.new()
	_tabs.custom_minimum_size.x = 150
	_tabs.add_theme_constant_override("separation", 4)
	main.add_child(_tabs)
	var mid := VBoxContainer.new()
	mid.add_theme_constant_override("separation", 8)
	main.add_child(mid)
	mid.add_child(_sub("Gegenstände", "Ziehen zum Verschieben · Doppelklick benutzt"))
	_grid = GridContainer.new()
	_grid.columns = 6
	_grid.add_theme_constant_override("h_separation", 6)
	_grid.add_theme_constant_override("v_separation", 6)
	mid.add_child(_grid)
	mid.add_child(_sub("Schnellzugriff", "hierher ziehen · Tasten 1–5 · Rechtsklick leert"))
	_hotbar = HBoxContainer.new()
	_hotbar.add_theme_constant_override("separation", 6)
	mid.add_child(_hotbar)
	var det := PanelContainer.new()
	det.add_theme_stylebox_override("panel", UiStyle.box(Color(0.07, 0.09, 0.13, 0.9), UiStyle.RADIUS, UiStyle.BORDER, 14.0))
	det.custom_minimum_size = Vector2(300, 0)
	main.add_child(det)
	_details = VBoxContainer.new()
	_details.add_theme_constant_override("separation", 6)
	det.add_child(_details)
	visible = false
	# Der Kern schickt nach jedem Aufruf alle Teilbereiche – neu aufbauen nur, wenn sich das Inventar wirklich ändert
	CoreClient.state_changed.connect(func(keys: Array) -> void:
		if visible and keys.has("playerInv"):
			var j := JSON.stringify(CoreClient.state.get("playerInv", {}))
			if j != _last_inv:
				render())


func _head() -> Control:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 16)
	h.add_child(UiStyle.label("Inventar", 24, Color.WHITE))
	var w := VBoxContainer.new()
	w.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	w.add_theme_constant_override("separation", 3)
	var line := HBoxContainer.new()
	line.add_theme_constant_override("separation", 8)
	line.add_child(UiStyle.label("Last", 12, UiStyle.MUTED))
	_weight_text = UiStyle.label("", 14, UiStyle.TEXT)
	line.add_child(_weight_text)
	_bag_text = UiStyle.label("", 12, UiStyle.MUTED)
	line.add_child(_bag_text)
	w.add_child(line)
	_weight_back = ColorRect.new()
	_weight_back.color = Color(0.2, 0.25, 0.32, 0.8)
	_weight_back.custom_minimum_size = Vector2(260, 6)
	_weight_bar = ColorRect.new()
	_weight_bar.color = UiStyle.ACCENT
	_weight_back.add_child(_weight_bar)
	w.add_child(_weight_back)
	h.add_child(w)
	var sort := UiStyle.button("Sortieren", func() -> void: _act("inventory/inventory.sortInventory", []), "ghost")
	sort.name = "Sortieren"
	sort.tooltip_text = "Nach Kategorie und Wert sortieren"
	h.add_child(sort)
	var x := UiStyle.button("✕", close, "ghost")
	x.tooltip_text = "Schließen (I / Esc)"
	h.add_child(x)
	return h


func _sub(title: String, hint: String) -> Control:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 10)
	h.add_child(UiStyle.label(title.to_upper(), 11, UiStyle.MUTED))
	h.add_child(UiStyle.label(hint, 11, UiStyle.DIM))
	return h


## ---------------------------------------------------------------- Öffnen/Schließen
func open() -> void:
	visible = true
	var inv := _inv()
	if selected == "" or _entry(selected).is_empty():
		var list: Array = (inv.get("items", []) as Array).duplicate()
		list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return int(a.slot) < int(b.slot))
		selected = str(list[0].uid) if not list.is_empty() else ""
	render()


func close() -> void:
	if not visible:
		return
	visible = false
	closed.emit()


func _inv() -> Dictionary:
	var v: Variant = CoreClient.state.get("playerInv")
	return v if v is Dictionary else {"items": [], "hotbar": [], "worn": []}


func _entry(uid: String) -> Dictionary:
	for e in _inv().get("items", []):
		if str(e.uid) == uid:
			return e
	return {}


func def_of(e: Dictionary) -> Dictionary:
	return items_data.get("items", {}).get(str(e.get("def", "")), {})


func icon(key: String) -> Texture2D:
	if not _icons.has(key):
		var path := ICON_DIR + key + ".svg"
		_icons[key] = load(path) if ResourceLoader.exists(path) else (load(ICON_DIR + "notebook.svg") if ResourceLoader.exists(ICON_DIR + "notebook.svg") else null)
	return _icons[key]


func total_weight(inv: Dictionary) -> float:
	var w := 0.0
	for e in inv.get("items", []):
		w += float(def_of(e).get("weight", 0.0)) * float(e.get("qty", 1))
	return w


func _rarity_color(d: Dictionary) -> Color:
	return Color(str(items_data.get("rarityColor", {}).get(str(d.get("rarity", "")), "#9aa6b5")))


## ---------------------------------------------------------------- Aktionen (Kern)
func _act(fn: String, args: Array) -> void:
	if not core_call.is_valid():
		return
	var r: Dictionary = await core_call.call(fn, args)
	var msg: Variant = r.get("value") if r.get("ok", false) else r.get("error")
	if msg is String and msg != "":
		_notify(msg)


func _notify(text: String) -> void:
	var w := get_parent()
	while w and not w.has_method("hud_toast"):
		w = w.get_parent()
	if w:
		w.hud_toast(text, "warning", "Inventar")


func use_entry(e: Dictionary) -> void:
	if str(def_of(e).get("use", "")) == "karte":
		close()
		map_requested.emit()
		return
	_act("inventory/inventory.useItem", [str(e.uid)])


func _drop(e: Dictionary, qty: int) -> void:
	var pose: Dictionary = drop_pose.call() if drop_pose.is_valid() else {"x": 0.0, "y": 0.0, "z": 0.0, "ry": 0.0}
	_act("inventory/inventory.dropItem", [str(e.uid), qty, pose])


## ---------------------------------------------------------------- Darstellung
func render() -> void:
	if not visible:
		return
	var inv := _inv()
	_last_inv = JSON.stringify(inv)
	if selected != "" and _entry(selected).is_empty():
		selected = ""
	_render_head(inv)
	_render_tabs(inv)
	_render_grid(inv)
	_render_hotbar(inv)
	_render_details(inv)


func _render_head(inv: Dictionary) -> void:
	var w := total_weight(inv)
	_cap = maxf(_cap, 0.1)
	_weight_ratio = clampf(w / _cap, 0.0, 1.0)
	_weight_text.text = "%s / %s" % [UiStyle.kg(w), UiStyle.kg(_cap)]
	var bag: Variant = inv.get("bag")
	_bag_text.text = ("%s umgehängt" % def_of(_entry(str(bag))).get("name", "Tasche")) if bag != null and str(bag) != "" else "keine Tasche"
	_weight_bar.color = UiStyle.ERR if _weight_ratio > 0.9 else (UiStyle.WARN if _weight_ratio > 0.75 else UiStyle.ACCENT)
	# Tragfähigkeit rechnet der Kern (Taschen, Ausrüstung)
	if core_call.is_valid() and CoreClient.online:
		var r: Dictionary = await core_call.call("inventory/inventory.carryCapacity", [inv])
		if r.get("ok", false) and (r.value is float or r.value is int):
			_cap = float(r.value)
			_weight_ratio = clampf(w / _cap, 0.0, 1.0)
			_weight_text.text = "%s / %s" % [UiStyle.kg(w), UiStyle.kg(_cap)]
	else:
		_cap = float(items_data.get("baseCarry", 6.0))


func _render_tabs(inv: Dictionary) -> void:
	for c in _tabs.get_children():
		_tabs.remove_child(c)
		c.queue_free()
	var counts := {}
	for e in inv.get("items", []):
		var cat := str(def_of(e).get("category", "sonstiges"))
		counts[cat] = int(counts.get(cat, 0)) + 1
	var tabs := [["alle", "Alle", (inv.get("items", []) as Array).size()]]
	for cat in items_data.get("categoryOrder", []):
		tabs.append([cat, str(items_data.get("categoryLabel", {}).get(cat, cat)), int(counts.get(cat, 0))])
	for t in tabs:
		var b := UiStyle.button("%s   %d" % [t[1], t[2]], func() -> void:
			filter = t[0]
			render(), "primary" if filter == t[0] else "ghost")
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.name = "Tab_" + str(t[0])
		_tabs.add_child(b)


func _cell_box(sel: bool, col: Color, filled: bool) -> StyleBoxFlat:
	var s := UiStyle.box(Color(0.09, 0.12, 0.17, 0.95) if filled else Color(0.06, 0.08, 0.11, 0.7), 8, col if filled else UiStyle.BORDER, 4.0, 1)
	s.border_width_bottom = 3 if filled else 1
	if sel:
		s.border_color = UiStyle.ACCENT
		s.set_border_width_all(2)
		s.bg_color = Color(0.12, 0.18, 0.28, 0.95)
	return s


func _make_cell(e: Dictionary, slot: int) -> Cell:
	var c := Cell.new()
	c.custom_minimum_size = CELL
	c.mouse_filter = Control.MOUSE_FILTER_STOP
	var inv := _inv()
	if e.is_empty():
		c.add_theme_stylebox_override("panel", _cell_box(false, UiStyle.BORDER, false))
		if slot >= 0:
			c.on_drop = func(d: Dictionary) -> void:
				if d.from == "grid":
					_act("inventory/inventory.moveItem", [d.uid, slot])
				else:
					_act("inventory/inventory.assignHotbar", [d.index, null])
		return c
	var d := def_of(e)
	var col := _rarity_color(d)
	c.add_theme_stylebox_override("panel", _cell_box(selected == str(e.uid), col, true))
	c.tooltip_text = str(d.get("name", e.def))
	var stack := Control.new()
	stack.mouse_filter = Control.MOUSE_FILTER_IGNORE
	c.add_child(stack)
	var tr := TextureRect.new()
	tr.texture = icon(str(d.get("icon", "notebook")))
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	tr.offset_left = 6
	tr.offset_top = 6
	tr.offset_right = -6
	tr.offset_bottom = -6
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	stack.add_child(tr)
	var qty := int(e.get("qty", 1))
	if qty > 1:
		var q := UiStyle.label(("%d €" % qty) if str(e.def) == "bargeld" else "×%d" % qty, 11, Color.WHITE)
		q.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
		q.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		q.grow_vertical = Control.GROW_DIRECTION_BEGIN
		q.add_theme_color_override("font_outline_color", Color.BLACK)
		q.add_theme_constant_override("outline_size", 4)
		stack.add_child(q)
	var hot := (inv.get("hotbar", []) as Array).find(e.uid)
	if hot >= 0:
		var hk := UiStyle.label(str(hot + 1), 11, UiStyle.ACCENT.lightened(0.3))
		hk.position = Vector2(2, 0)
		stack.add_child(hk)
	var tag := ""
	if inv.get("bag") == e.uid:
		tag = "umgehängt"
	elif (inv.get("worn", []) as Array).has(e.uid):
		tag = "getragen"
	elif inv.get("lightOn") == e.uid:
		tag = "an"
	if tag != "":
		var tl := UiStyle.label(tag, 10, UiStyle.OK)
		tl.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
		tl.grow_vertical = Control.GROW_DIRECTION_BEGIN
		stack.add_child(tl)
	c.drag_data = {"from": "grid", "uid": str(e.uid)}
	c.on_click = func() -> void:
		selected = str(e.uid)
		render()
	c.on_double = func() -> void: use_entry(e)
	if slot >= 0:
		c.on_drop = func(dd: Dictionary) -> void:
			if dd.from == "grid" and dd.uid != str(e.uid):
				_act("inventory/inventory.moveItem", [dd.uid, slot])
			elif dd.from == "hotbar":
				_act("inventory/inventory.assignHotbar", [dd.index, null])
	return c


func _render_grid(inv: Dictionary) -> void:
	for c in _grid.get_children():
		_grid.remove_child(c)
		c.queue_free()
	var size := int(items_data.get("grid", 30))
	if filter == "alle":
		var by_slot := {}
		for e in inv.get("items", []):
			by_slot[int(e.slot)] = e
		for i in size:
			_grid.add_child(_make_cell(by_slot.get(i, {}), i))
	else:
		var list: Array = (inv.get("items", []) as Array).filter(func(e: Dictionary) -> bool: return str(def_of(e).get("category", "")) == filter)
		list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return int(a.slot) < int(b.slot))
		for e in list:
			_grid.add_child(_make_cell(e, -1))
		for i in range(list.size(), maxi(12, int(ceil(list.size() / 6.0)) * 6)):
			_grid.add_child(_make_cell({}, -1))


func _render_hotbar(inv: Dictionary) -> void:
	for c in _hotbar.get_children():
		_hotbar.remove_child(c)
		c.queue_free()
	var bar: Array = inv.get("hotbar", [])
	for i in int(items_data.get("hotbarSize", 5)):
		var uid: Variant = bar[i] if i < bar.size() else null
		var e := _entry(str(uid)) if uid != null else {}
		var c := Cell.new()
		c.name = "Schnellzugriff_%d" % (i + 1)
		c.custom_minimum_size = CELL
		var s := _cell_box(int(inv.get("selected", -1)) == i, _rarity_color(def_of(e)) if not e.is_empty() else UiStyle.BORDER, not e.is_empty())
		c.add_theme_stylebox_override("panel", s)
		var stack := Control.new()
		stack.mouse_filter = Control.MOUSE_FILTER_IGNORE
		c.add_child(stack)
		var k := UiStyle.label(str(i + 1), 11, UiStyle.MUTED)
		k.position = Vector2(3, 0)
		stack.add_child(k)
		if e.is_empty():
			var fr := UiStyle.label("frei", 11, UiStyle.DIM)
			fr.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
			stack.add_child(fr)
			c.tooltip_text = "Freier Platz"
		else:
			var tr := TextureRect.new()
			tr.texture = icon(str(def_of(e).get("icon", "notebook")))
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
			tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			tr.offset_left = 10
			tr.offset_top = 10
			tr.offset_right = -10
			tr.offset_bottom = -10
			tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
			stack.add_child(tr)
			c.tooltip_text = "%s – Rechtsklick entfernt" % def_of(e).get("name", "")
			c.drag_data = {"from": "hotbar", "index": i, "uid": str(e.uid)}
			c.on_click = func() -> void:
				selected = str(e.uid)
				render()
			c.on_right = func() -> void: _act("inventory/inventory.assignHotbar", [i, null])
		c.on_drop = func(d: Dictionary) -> void: _act("inventory/inventory.assignHotbar", [i, d.uid])
		_hotbar.add_child(c)


func _render_details(inv: Dictionary) -> void:
	for c in _details.get_children():
		_details.remove_child(c)
		c.queue_free()
	_details.add_child(UiStyle.label("DETAILS", 11, UiStyle.MUTED))
	var e := _entry(selected)
	if e.is_empty():
		var l := UiStyle.label("Wähle einen Gegenstand aus." if not (inv.get("items", []) as Array).is_empty() else "Das Inventar ist leer.", 14, UiStyle.MUTED)
		_details.add_child(l)
		return
	var d := def_of(e)
	var hero := TextureRect.new()
	hero.texture = icon(str(d.get("icon", "notebook")))
	hero.custom_minimum_size = Vector2(112, 112)
	hero.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	hero.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	hero.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_details.add_child(hero)
	_details.add_child(UiStyle.label(str(d.get("name", e.def)), 19, Color.WHITE))
	_details.add_child(UiStyle.label("%s · %s" % [items_data.get("rarityLabel", {}).get(str(d.get("rarity", "")), ""), items_data.get("categoryLabel", {}).get(str(d.get("category", "")), "")], 12, _rarity_color(d)))
	var desc := UiStyle.label(str(d.get("desc", "")), 13, UiStyle.MUTED.lightened(0.2))
	desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	desc.custom_minimum_size.x = 270
	_details.add_child(desc)
	var status: Array[String] = []
	if inv.get("bag") == e.uid:
		status.append("Umgehängt")
	if (inv.get("worn", []) as Array).has(e.uid):
		status.append("Getragen")
	if inv.get("lightOn") == e.uid:
		status.append("Eingeschaltet")
	if e.get("stolen", false):
		status.append("Aus einem Einbruch")
	if not status.is_empty():
		_details.add_child(UiStyle.label(" · ".join(status), 12, UiStyle.OK))
	var qty := int(e.get("qty", 1))
	var w := float(d.get("weight", 0.0))
	_row("Menge", ("%d €" % qty) if str(e.def) == "bargeld" else str(qty))
	_row("Gewicht", ("%s (%s je Stück)" % [UiStyle.kg(w * qty), UiStyle.kg(w)]) if qty > 1 else UiStyle.kg(w))
	if e.has("cond"):
		_row("Zustand", "%d %%" % int(e.cond))
	if d.has("carry"):
		_row("Tragfähigkeit", "+" + UiStyle.kg(float(d.carry)))
	var bar: Array = inv.get("hotbar", [])
	var hot := bar.find(e.uid)
	if hot >= 0:
		_row("Schnellzugriff", "Taste %d" % (hot + 1))
	var sell_row := _row("Verkauf", "…")
	var actions := VBoxContainer.new()
	actions.add_theme_constant_override("separation", 5)
	_details.add_child(actions)
	var use_btn := UiStyle.button("Benutzen", func() -> void: use_entry(e), "primary")
	use_btn.name = "Benutzen"
	use_btn.disabled = true
	actions.add_child(use_btn)
	var free_hot := bar.find(null)
	if hot >= 0:
		actions.add_child(UiStyle.button("Von Taste %d entfernen" % (hot + 1), func() -> void: _act("inventory/inventory.assignHotbar", [hot, null])))
	else:
		var hb := UiStyle.button("Auf Taste %d legen" % (free_hot + 1) if free_hot >= 0 else "Schnellzugriff voll", func() -> void: _act("inventory/inventory.assignHotbar", [free_hot, str(e.uid)]))
		hb.name = "AufTaste"
		hb.disabled = free_hot < 0
		actions.add_child(hb)
	var drop := UiStyle.button("1 ablegen" if qty > 1 else "Ablegen", func() -> void: _drop(e, 1))
	drop.name = "Ablegen"
	actions.add_child(drop)
	if qty > 1:
		actions.add_child(UiStyle.button("Alle ablegen", func() -> void: _drop(e, qty)))
	var sell := UiStyle.button("1 verkaufen" if qty > 1 else "Verkaufen", func() -> void: _act("inventory/inventory.sellItem", [str(e.uid), 1]))
	sell.name = "Verkaufen"
	sell.disabled = true
	actions.add_child(sell)
	var hint := UiStyle.label("", 12, UiStyle.WARN)
	hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	hint.custom_minimum_size.x = 270
	_details.add_child(hint)
	# Benutzen/Verkaufen: Regeln im Kern (Bezeichnung, Hinweis, Preis)
	_detail_req += 1
	var req := _detail_req
	if not core_call.is_valid() or not CoreClient.online:
		sell_row.text = "–"
		hint.text = "Benutzen und Verkaufen brauchen den Spielkern."
		return
	var label: Dictionary = await core_call.call("inventory/inventory.useLabel", [e])
	var quote: Dictionary = await core_call.call("inventory/inventory.sellQuote", [e, 1])
	if req != _detail_req or not is_instance_valid(use_btn):
		return
	if label.get("ok", false) and label.value is String:
		use_btn.text = label.value
		use_btn.disabled = false
	else:
		var h: Dictionary = await core_call.call("inventory/inventory.useHint", [e])
		if req == _detail_req and is_instance_valid(hint):
			hint.text = str(h.get("value", "")) if h.get("ok", false) else ""
	if quote.get("ok", false) and quote.value is Dictionary:
		var q: Dictionary = quote.value
		if q.get("ok", false):
			var price := CoreClient.format_money(float(q.get("amount", 0.0))) if str(q.get("currency", "eur")) == "eur" else "%s NXC (≈ %s)" % [str(q.get("amount", 0)), CoreClient.format_money(float(q.get("eur", 0.0)))]
			sell_row.text = ("%s je Stück" % price) if qty > 1 else price
			sell.disabled = false
			sell.tooltip_text = "über %s" % str(q.get("via", ""))
		else:
			sell_row.text = str(q.get("reason", "–"))


func _row(k: String, v: String) -> Label:
	var h := HBoxContainer.new()
	var kl := UiStyle.label(k, 13, UiStyle.MUTED)
	kl.custom_minimum_size.x = 110
	h.add_child(kl)
	var vl := UiStyle.label(v, 13, UiStyle.TEXT)
	vl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vl.custom_minimum_size.x = 160
	h.add_child(vl)
	_details.add_child(h)
	return vl


func _process(_delta: float) -> void:
	if visible:
		_weight_bar.size = Vector2(_weight_back.size.x * _weight_ratio, _weight_back.size.y)
