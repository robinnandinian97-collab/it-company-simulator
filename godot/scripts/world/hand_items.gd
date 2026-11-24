class_name HandItems
extends Node
## Spielerinventar in der Welt (G3 – GRAPHICS_UPGRADE.md; Übertragung von src/world/handItems.ts und der
## Schnellzugriffsleiste aus src/ui): Zustand und Regeln liegen im Spielkern (`playerInv`, src/systems/inventory) –
## hier nur Anzeige und Eingaben.
##  - Schnellzugriffsleiste 1–5 unten in der Mitte (Name, Seltenheitsfarbe, Auswahl), Tasten 1–5 wählen
##  - R benutzt den gewählten Gegenstand (Lampe an/aus, Energydrink, Geldbörse …; Stadtplan öffnet die Karte)
##  - Q legt den gewählten Gegenstand vor der Figur ab; abgelegte Gegenstände liegen als Päckchen mit Leuchtstreifen
##    in der Seltenheitsfarbe in der Welt, E hebt sie wieder auf
##  - Lampe: Lichtkegel aus der Blickrichtung (Taschenlampe rechts, Kopflampe an der Stirn, rotes Licht)
##  - Laufgeschwindigkeit nach Last und Energydrink wie im Hauptspiel (Game.ts: loadSpeed × 1,12)

const ITEMS_PATH := "res://data/items.json"
const BASE_CARRY := 6.0
const SLOT := Vector2(96, 54)

var world: Node            ## world_main (core_call, player, minimap)
var player: Player
var defs := {}             ## Gegenstands-ID → Definition (data/items.json)
var rarity_color := {}
var hotbar_size := 5
var inv := {}              ## aktueller Stand playerInv aus dem Kern
var lamp: SpotLight3D
var suppressed := false    ## z. B. während der Fahrt
var _bar: HBoxContainer
var _slots: Array[PanelContainer] = []
var _dropped_root: Node3D
var _dropped := {}         ## uid → InteractPoint


func setup(main: Node, p: Player, ui: CanvasLayer) -> void:
	world = main
	player = p
	var f := FileAccess.open(ITEMS_PATH, FileAccess.READ)
	if f:
		var d: Variant = JSON.parse_string(f.get_as_text())
		if d is Dictionary:
			defs = d.get("items", {})
			rarity_color = d.get("rarityColor", {})
			hotbar_size = int(d.get("hotbarSize", 5))
	# Lampe am Kopf (dreht mit dem Blick); Licht existiert immer, aus = Energie 0 (keine Shader-Neuübersetzung)
	lamp = SpotLight3D.new()
	lamp.name = "Spielerlampe"
	lamp.light_energy = 0.0
	lamp.spot_range = 26.0
	lamp.spot_angle = 24.0
	lamp.spot_attenuation = 1.4
	lamp.shadow_enabled = true
	player.pivot.add_child(lamp)
	_dropped_root = Node3D.new()
	_dropped_root.name = "AbgelegteGegenstaende"
	main.add_child(_dropped_root)
	_build_bar(ui)
	refresh({})


## ---------------------------------------------------------------- Anzeige
func _build_bar(ui: CanvasLayer) -> void:
	_bar = HBoxContainer.new()
	_bar.name = "Schnellzugriff"
	_bar.add_theme_constant_override("separation", 6)
	_bar.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_bar.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_bar.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_bar.position.y -= 14
	ui.add_child(_bar)
	for i in hotbar_size:
		var p := PanelContainer.new()
		p.custom_minimum_size = SLOT
		var l := Label.new()
		l.name = "Text"
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.add_theme_font_size_override("font_size", 12)
		l.custom_minimum_size = SLOT - Vector2(8, 8)
		p.add_child(l)
		_bar.add_child(p)
		_slots.append(p)


func _slot_style(selected: bool, border: Color) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = Color(0.06, 0.08, 0.11, 0.82 if selected else 0.62)
	s.border_color = Color("3b8cff") if selected else border
	s.set_border_width_all(3 if selected else 1)
	s.border_width_bottom = 4 if not selected else 3
	s.set_corner_radius_all(6)
	s.set_content_margin_all(4)
	return s


func entry(uid: Variant) -> Dictionary:
	if uid == null:
		return {}
	for e in inv.get("items", []):
		if str(e.uid) == str(uid):
			return e
	return {}


func def_of(e: Dictionary) -> Dictionary:
	return defs.get(str(e.get("def", "")), {})


## Gewählter Eintrag (oder leer)
func selected_entry() -> Dictionary:
	var sel := int(inv.get("selected", -1))
	var bar: Array = inv.get("hotbar", [])
	if sel < 0 or sel >= bar.size():
		return {}
	return entry(bar[sel])


## Zustand aus dem Kern übernehmen (playerInv)
func refresh(p_inv: Dictionary) -> void:
	inv = p_inv
	var bar: Array = inv.get("hotbar", [])
	var sel := int(inv.get("selected", -1))
	for i in _slots.size():
		var e := entry(bar[i]) if i < bar.size() else {}
		var d := def_of(e)
		var border := Color(rarity_color.get(str(d.get("rarity", "")), "#4a5563"))
		_slots[i].add_theme_stylebox_override("panel", _slot_style(i == sel and not e.is_empty(), border))
		var text := "%d" % (i + 1)
		if not e.is_empty():
			text += "\n" + str(d.get("name", e.def))
			if int(e.get("qty", 1)) > 1:
				text += " ×%d" % int(e.qty)
			if str(inv.get("lightOn", "")) == str(e.uid):
				text += " · an"
		(_slots[i].get_node("Text") as Label).text = text
		(_slots[i].get_node("Text") as Label).modulate = Color(1, 1, 1, 1.0 if not e.is_empty() else 0.45)
	_sync_dropped(inv.get("dropped", []))
	player.speed_factor = _speed_factor()


func _speed_factor() -> float:
	var weight := 0.0
	for e in inv.get("items", []):
		weight += float(def_of(e).get("weight", 0.0)) * float(e.get("qty", 1))
	var cap := BASE_CARRY
	var bag := entry(inv.get("bag"))
	if not bag.is_empty():
		cap += float(def_of(bag).get("carry", 0.0))
	var f := 0.9 if weight / cap > 0.75 else 1.0
	var c: Dictionary = CoreClient.clock
	var now := (int(c.get("day", 1)) - 1) * 1440 + int(c.get("minute", 0))
	if float(inv.get("boostUntil", 0)) > now:
		f *= 1.12
	return f


## ---------------------------------------------------------------- Abgelegte Gegenstände
func _sync_dropped(list: Array) -> void:
	var keep := {}
	for d in list:
		var e: Dictionary = d.entry
		var uid := str(e.uid)
		keep[uid] = true
		if _dropped.has(uid):
			continue
		var def := def_of(e)
		var ip := InteractPoint.new()
		ip.name = "Abgelegt_" + uid
		ip.reach = 1.8
		var label := str(def.get("name", e.def))
		ip.prompt_cb = func() -> String: return "%s aufheben" % label
		ip.act_cb = func() -> void: pick_up(uid)
		ip.add_to_group("interactable")
		_dropped_root.add_child(ip)
		ip.global_position = Vector3(float(d.x), float(d.y) + 0.07, float(d.z))
		ip.rotation.y = float(d.get("ry", 0.0))
		var box := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.3, 0.12, 0.22)
		box.mesh = bm
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color("6b5a44")
		mat.roughness = 0.9
		box.material_override = mat
		ip.add_child(box)
		var strip := MeshInstance3D.new()
		var sm := BoxMesh.new()
		sm.size = Vector3(0.31, 0.025, 0.05)
		strip.mesh = sm
		var glow := StandardMaterial3D.new()
		var rc := Color(rarity_color.get(str(def.get("rarity", "")), "#9aa6b5"))
		glow.albedo_color = rc
		glow.emission_enabled = true
		glow.emission = rc
		glow.emission_energy_multiplier = 2.5
		strip.material_override = glow
		strip.position.y = 0.065
		ip.add_child(strip)
		_dropped[uid] = ip
	for uid in _dropped.keys():
		if not keep.has(uid):
			(_dropped[uid] as Node).queue_free()
			_dropped.erase(uid)


func dropped_count() -> int:
	return _dropped.size()


## ---------------------------------------------------------------- Aktionen (über den Kern)
func select(index: int) -> void:
	await _call("inventory/inventory.selectHotbar", [index])


func use_selected() -> void:
	var e := selected_entry()
	if e.is_empty():
		return
	if str(def_of(e).get("use", "")) == "karte" and world.nav:
		world.nav.minimap.set_big(not world.nav.minimap.big)
		return
	await _call("inventory/inventory.useItem", [str(e.uid)])


func drop_selected() -> void:
	var e := selected_entry()
	if e.is_empty():
		return
	var yaw := player.view_yaw
	var p := player.global_position + Basis(Vector3.UP, yaw) * Vector3(0, 0, -0.8)
	await _call("inventory/inventory.dropItem", [str(e.uid), 1, {"x": p.x, "y": 0.0, "z": p.z, "ry": yaw}])


func pick_up(uid: String) -> void:
	await _call("inventory/inventory.pickUpDropped", [uid])


func _call(fn: String, args: Array) -> void:
	var r: Dictionary = await world.core_call(fn, args)
	var msg: Variant = r.get("value") if r.get("ok", false) else r.get("error")
	if msg is String and msg != "":
		world._on_core_event("notify", {"kind": "warning", "text": msg})


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	if not player.active or player.frozen or player.flying:
		return
	var k: int = event.keycode
	if k >= KEY_1 and k < KEY_1 + hotbar_size:
		select(k - KEY_1)
	elif k == KEY_R:
		use_selected()
	elif k == KEY_Q:
		drop_selected()


## ---------------------------------------------------------------- Lampe
func _process(_delta: float) -> void:
	var on_uid: Variant = inv.get("lightOn")
	var on := on_uid != null and str(on_uid) != "" and player.active and not suppressed
	if not on:
		lamp.light_energy = 0.0
		lamp.visible = false
		return
	var head := str(entry(on_uid).get("def", "")) == "kopflampe"
	lamp.visible = true
	lamp.position = Vector3(0.0, 0.08, 0.0) if head else Vector3(0.22, -0.22, 0.0)
	lamp.light_color = Color("ff6a5a") if head else Color("fff1d6")
	lamp.light_energy = 3.0 if head else 6.0
	lamp.spot_angle = 34.0 if head else 24.0


func light_on() -> bool:
	return lamp.visible and lamp.light_energy > 0.0
