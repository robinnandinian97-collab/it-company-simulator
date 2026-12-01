class_name ToolPanel
extends Control
## G5d · Werkzeugfenster aus dem Hauptspiel (Server-Manager …): Die Oberflächenklasse läuft im Kern (core/uiBridge.ts,
## core.panel*), Godot zeigt ihre Momentaufnahmen mit ViewBlocks und meldet Klicks, Eingaben und Enter zurück.
## Esc schließt; schließt sich die Oberfläche selbst (z. B. Schließen-Knopf), meldet der Kern open = false.

signal closed
## Oberfläche will nach dem Schließen ins Firmenmenü (z. B. PC-Montage → „Zum Großhandel“)
signal goto_requested(section: String)

## Kernaufruf: func(fn: String, args: Array) -> Dictionary (await)
var core: Callable
var kind := ""
var _content: VBoxContainer
var _scroll: ScrollContainer
var _picks := {}
var _busy := false
var _sig := ""
var _t := 0.0
## Minispiel läuft (Kern meldet live) → schneller aktualisieren, Leertaste weiterleiten
var live := false
## Ergebnis von „Zeiger gedrückt“ – erst nach dem Loslassen zeichnen, sonst ersetzt der Neuaufbau die Fläche mitten im Zug
var _held: Variant = null


func _init() -> void:
	name = "Werkzeugfenster"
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
	win.anchor_left = 0.03
	win.anchor_right = 0.97
	win.anchor_top = 0.04
	win.anchor_bottom = 0.96
	add_child(win)
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	win.add_child(_scroll)
	var m := MarginContainer.new()
	m.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for side in ["left", "right", "top", "bottom"]:
		m.add_theme_constant_override("margin_" + side, 18)
	_scroll.add_child(m)
	_content = VBoxContainer.new()
	_content.name = "Inhalt"
	_content.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_content.add_theme_constant_override("separation", 10)
	m.add_child(_content)


func _input(e: InputEvent) -> void:
	if visible and live and e is InputEventKey and e.pressed and not e.echo and e.keycode == KEY_SPACE:
		get_viewport().set_input_as_handled()
		send_key("Space")


## Taste an die Oberfläche im Kern (Minispiele)
func send_key(code: String) -> void:
	var r := await _call("core.panelKey", [kind, code])
	_apply(r, false)


func _call(fn: String, args: Array = []) -> Dictionary:
	if not core.is_valid():
		return {"ok": false, "error": "kein Kern"}
	return await core.call(fn, args)


## Oberfläche öffnen (args wie open() der Klasse, z. B. Modus „own“/„exercise“/„project“ des Server-Managers)
func open(k: String, args: Array = []) -> void:
	kind = k
	visible = true
	var r := await _call("core.panelOpen", [k] + args)
	_apply(r, true)


func close() -> void:
	if not visible:
		return
	visible = false
	_call("core.panelClose", [kind])
	closed.emit()


func _apply(r: Dictionary, reset: bool) -> void:
	if not r.get("ok", false) or not r.value is Dictionary:
		_render([{"type": "text", "text": str(r.get("error", "Diese Oberfläche braucht den Spielkern.")), "style": "err"}], reset)
		return
	if not bool(r.value.get("open", true)):
		visible = false
		closed.emit()
		if str(r.value.get("goto", "")) != "":
			goto_requested.emit(str(r.value.goto))
		return
	live = bool(r.value.get("live", false))
	_render(r.value.blocks, reset)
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


func _event(a: Dictionary, picks: Dictionary) -> void:
	if not a.has("h"):
		return
	# Klicks während eines laufenden Ereignisses nacheinander abarbeiten (nicht verwerfen)
	while _busy:
		await get_tree().process_frame
	_busy = true
	if not a.has("key") and not a.has("pointer"):
		Sfx.play("click", 0.5)
	var forms := {}
	for k in picks:
		forms[str(k)] = picks[k]
	var r: Dictionary
	if a.has("pointer"):
		r = await _call("core.panelPointer", [kind, int(a.h), str(a.pointer), float(a.x), float(a.y)])
	else:
		r = await _call("core.panelEvent", [kind, int(a.h), forms, a.get("value"), a.get("key")])
	_busy = false
	if a.get("pointer") == "pointerdown":
		_held = r
		return
	_held = null
	_apply(r, false)


## Spielstand, von dem die Oberfläche abhängt (Serverumgebungen, Aufträge) – nur bei Änderung neu holen
func _state_sig() -> String:
	var st: Dictionary = CoreClient.state
	var c: Dictionary = st.get("company", {}) if st.get("company") is Dictionary else {}
	var t: Dictionary = st.get("time", {}) if st.get("time") is Dictionary else {}
	if kind == "netlab":
		return str(hash(JSON.stringify([st.get("lab"), st.get("tickets")])))
	if kind == "keller":
		return str(hash(JSON.stringify([st.get("underground"), c.get("money"), c.get("level"), st.get("inventory"), st.get("night"), st.get("gearShop"), t.get("day"), int(t.get("minute", 0)) >> 4])))
	return str(hash(JSON.stringify([st.get("srv"), st.get("tickets"), c.get("name")])))


func _process(delta: float) -> void:
	if not visible or _busy:
		return
	# gedrückt, aber kein Loslassen auf der Fläche (Maus außerhalb losgelassen) → Ansicht trotzdem aktualisieren
	if _held != null and not Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
		var h: Dictionary = _held
		_held = null
		_apply(h, false)
		return
	_t -= delta
	if _t > 0.0:
		return
	_t = 0.08 if live else 0.5
	var sg := _state_sig()
	if live or sg != _sig:
		_sig = sg
		var r := await _call("core.panelView", [kind])
		_apply(r, false)
