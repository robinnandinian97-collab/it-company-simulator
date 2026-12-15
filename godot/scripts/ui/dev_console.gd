class_name DevConsole
extends Control
## Entwicklerkonsole der Godot-Welt (G5a, nur DEV) nach src/dev/DevTools.ts. Taste F8.
## Verfügbar nur, wenn der Spielkern als DEV-Kern läuft (welcome.flavor = "dev" – nur dann sind dev/cheats.*
## freigegeben) oder Godot mit `--dev` gestartet wurde (lokale Befehle, Tests). Im Release gibt es weder die
## Kernfunktionen noch die Konsole.

signal closed

var world: Node                  ## world_main
var history: Array[String] = []
var _hist_i := 0
var _out: RichTextLabel
var _line: LineEdit
var commands := {}


static func available() -> bool:
	return CoreClient.flavor == "dev" or "--dev" in OS.get_cmdline_user_args()


func _ready() -> void:
	theme = UiStyle.theme()
	set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	offset_bottom = 340
	mouse_filter = Control.MOUSE_FILTER_STOP
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", UiStyle.box(Color(0.02, 0.03, 0.05, 0.94), 0, UiStyle.ACCENT.darkened(0.3), 10.0))
	p.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	var head := HBoxContainer.new()
	head.add_child(UiStyle.label("DEV-Konsole", 14, UiStyle.ACCENT.lightened(0.3)))
	head.add_child(UiStyle.label("  hilfe · ↑/↓ Verlauf · F8/Esc schließen", 12, UiStyle.DIM))
	v.add_child(head)
	_out = RichTextLabel.new()
	_out.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_out.scroll_following = true
	_out.selection_enabled = true
	_out.add_theme_font_override("normal_font", _mono())
	_out.add_theme_font_size_override("normal_font_size", 13)
	v.add_child(_out)
	_line = LineEdit.new()
	_line.placeholder_text = "Befehl eingeben (hilfe)"
	_line.add_theme_font_override("font", _mono())
	_line.text_submitted.connect(func(t: String) -> void:
		_line.clear()
		run(t))
	v.add_child(_line)
	_register()
	visible = false


func _mono() -> Font:
	var f := SystemFont.new()
	f.font_names = PackedStringArray(["Consolas", "Cascadia Mono", "Courier New", "monospace"])
	return f


func open() -> void:
	visible = true
	_line.grab_focus()


func close() -> void:
	visible = false
	closed.emit()


func print_line(text: String, color := UiStyle.TEXT) -> void:
	_out.push_color(color)
	_out.add_text(text + "\n")
	_out.pop()


func _input_event_keys(event: InputEventKey) -> bool:
	if event.keycode == KEY_UP and not history.is_empty():
		_hist_i = maxi(0, _hist_i - 1)
		_line.text = history[_hist_i]
		_line.caret_column = _line.text.length()
		return true
	if event.keycode == KEY_DOWN and not history.is_empty():
		_hist_i = mini(history.size(), _hist_i + 1)
		_line.text = history[_hist_i] if _hist_i < history.size() else ""
		return true
	return false


func _input(event: InputEvent) -> void:
	if visible and event is InputEventKey and event.pressed and _input_event_keys(event):
		get_viewport().set_input_as_handled()


## ---------------------------------------------------------------- Befehle
func _register() -> void:
	commands = {
		"hilfe": ["hilfe", "Befehle anzeigen", _c_help],
		"geld": ["geld <betrag> | geld +/-<betrag>", "Kapital setzen bzw. ändern", _c_money],
		"stufe": ["stufe <1–50>", "Unternehmensstufe setzen", func(a: Array) -> Variant: return await _cheat("setLevel", [_arg(a, 0)])],
		"xp": ["xp <menge>", "Erfahrungspunkte hinzufügen", func(a: Array) -> Variant: return await _cheat("addXp", [_arg(a, 0)])],
		"ruf": ["ruf <0–100>", "Reputation setzen", func(a: Array) -> Variant: return await _cheat("setReputation", [_arg(a, 0)])],
		"item": ["item <id|alle> [anzahl]", "Gegenstände ins Lager legen", func(a: Array) -> Variant: return await _cheat("spawnItem", [_arg(a, 0), int(_arg(a, 1, "1"))])],
		"items": ["items [filter]", "Gegenstands-IDs des Lagers auflisten", _c_items],
		"inv": ["inv <id> [anzahl]", "Gegenstand ins Spielerinventar legen (I)", _c_inv],
		"fahrzeug": ["fahrzeug <typ>", "Firmenfahrzeug auf dem Firmenparkplatz", func(a: Array) -> Variant: return await _cheat("spawnVehicle", [_arg(a, 0, "transporter")])],
		"fahrzeug-weg": ["fahrzeug-weg <id>", "Firmenfahrzeug entfernen", func(a: Array) -> Variant: return await _cheat("removeVehicle", [_arg(a, 0)])],
		"zeit": ["zeit <HH:MM> [tag]", "Spielzeit setzen", _c_time],
		"god": ["god [an|aus]", "Godmode: Kapital und Reputation sinken nicht", func(a: Array) -> Variant: return await _cheat("setGodmode", [_arg(a, 0, "an")])],
		"tp": ["tp <ziel> | tp <x> <z>", "Teleport (Ziele: ziele)", _c_tp],
		"ziele": ["ziele", "Teleport-Ziele auflisten", func(_a: Array) -> Variant: return "\n".join(_targets().keys())],
		"pos": ["pos", "eigene Position", _c_pos],
		"flug": ["flug [an|aus]", "Flugmodus / durch Wände", _c_fly],
		"fps": ["fps [an|aus]", "Leistungsanzeige", _c_fps],
		"passanten": ["passanten <anzahl> [rolle]", "Passanten in der Nähe erzeugen (G8)", _c_people],
		"speichern": ["speichern", "Spielstand speichern", func(_a: Array) -> Variant:
			var r: Dictionary = await world.core_call("core.save", [])
			return "gespeichert" if r.get("ok", false) else "Fehler: %s" % r.get("error", "")],
		"status": ["status", "Kern, Variante, Godot", func(_a: Array) -> Variant: return "Kern: %s · Variante %s · Godot %s · Rev %d" % ["verbunden" if CoreClient.online else "nicht verbunden", CoreClient.flavor, Engine.get_version_info().string, CoreClient.rev]],
		"leeren": ["leeren", "Ausgabe leeren", func(_a: Array) -> Variant:
			_out.clear()
			return null],
	}


func _arg(a: Array, i: int, default := "") -> String:
	return str(a[i]) if i < a.size() else default


func run(line: String) -> Variant:
	line = line.strip_edges()
	if line == "":
		return null
	history.append(line)
	_hist_i = history.size()
	print_line("> " + line, UiStyle.ACCENT.lightened(0.3))
	var parts := line.split(" ", false)
	var name_ := parts[0].to_lower()
	var args: Array = Array(parts.slice(1))
	if not commands.has(name_):
		print_line("Unbekannter Befehl „%s“ – hilfe zeigt alle Befehle." % name_, UiStyle.WARN)
		return null
	var res: Variant = await (commands[name_][2] as Callable).call(args)
	if res != null and str(res) != "":
		print_line(str(res))
	return res


func _c_help(a: Array) -> Variant:
	if not a.is_empty() and commands.has(str(a[0])):
		var c: Array = commands[str(a[0])]
		return "%s\n  %s" % [c[0], c[1]]
	var lines: Array[String] = []
	for k in commands.keys():
		lines.append("%s %s" % [str(commands[k][0]).rpad(34), commands[k][1]])
	if CoreClient.flavor != "dev":
		lines.append("(Kernbefehle wie geld/stufe/item brauchen den DEV-Kern – npm run dev)")
	return "\n".join(lines)


## Entwicklerfunktion des Kerns (nur DEV-Kern)
func _cheat(fn: String, args: Array) -> Variant:
	if CoreClient.flavor != "dev":
		return "Nur mit DEV-Kern verfügbar (Kern läuft als %s)" % CoreClient.flavor
	var r: Dictionary = await world.core_call("dev/cheats." + fn, args)
	return r.value if r.get("ok", false) else "Fehler: %s" % r.get("error", "")


func _c_money(a: Array) -> Variant:
	var v := _arg(a, 0)
	if v.begins_with("+") or v.begins_with("-"):
		return await _cheat("addMoney", [v])
	return await _cheat("setMoney", [v])


func _c_items(a: Array) -> Variant:
	var r: Variant = await _cheat("itemIds", [])
	if r is Array:
		var f := _arg(a, 0)
		return "\n".join((r as Array).filter(func(i: Variant) -> bool: return f == "" or str(i).contains(f)))
	return r


func _c_inv(a: Array) -> Variant:
	var r: Dictionary = await world.core_call("inventory/inventory.giveItem", [_arg(a, 0), int(_arg(a, 1, "1"))])
	if not r.get("ok", false):
		return "Fehler: %s" % r.get("error", "")
	return "ins Inventar gelegt" if r.value == null else str(r.value)


func _c_time(a: Array) -> Variant:
	var hm := _arg(a, 0)
	if not ":" in hm:
		return "Format: zeit HH:MM [tag]"
	var minute := int(hm.get_slice(":", 0)) * 60 + int(hm.get_slice(":", 1))
	var args: Array = [minute]
	if a.size() > 1:
		args.append(int(a[1]))
	return await _cheat("setTime", args)


func _targets() -> Dictionary:
	var t := {"firma": Vector3(4.5, 0.1, -2.0), "parkplatz": Vector3(15.0, 0.1, -6.0), "gewerbestrasse": Vector3(150.0, 0.1, -18.0), "park": Vector3(230.0, 0.1, -100.0), "kreuzung": Vector3(185.0, 0.1, -132.0)}
	for plot in world.builder.city.plots:
		t[str(plot.customerId)] = Vector3(float(plot.parking[0].x), 0.1, float(plot.parking[0].z))
	return t


func _c_tp(a: Array) -> Variant:
	var pos: Vector3
	if a.size() >= 2 and str(a[0]).is_valid_float():
		pos = Vector3(float(a[0]), 0.1, float(a[1]))
	else:
		var t := _targets()
		if not t.has(_arg(a, 0)):
			return "Unbekanntes Ziel – ziele zeigt alle"
		pos = t[_arg(a, 0)]
	if world.driving:
		world.driving.place(pos.x, pos.z, world.driving.heading())
	else:
		world.player.place(pos.x, pos.z, world.player.view_yaw)
	return "x %.1f  z %.1f" % [pos.x, pos.z]


func _c_pos(_a: Array) -> Variant:
	var p: Vector3 = world.player.global_position
	return "x %.2f  y %.2f  z %.2f  Blick %d°  (%s)" % [p.x, p.y, p.z, int(rad_to_deg(world.player.view_yaw)), world.builder.room_at(p.x, p.z)]


func _c_fly(a: Array) -> Variant:
	var on: bool = (not world.player.flying) if a.is_empty() else _arg(a, 0) == "an"
	world.player.set_flying(on)
	return "Flugmodus %s" % ("an" if on else "aus")


func _c_fps(a: Array) -> Variant:
	var on: bool = world.gfx.fps_anzeige != "an" if a.is_empty() else _arg(a, 0) == "an"
	world.gfx.set_option("fps_anzeige", "an" if on else "aus")
	return "Leistungsanzeige %s" % ("an" if on else "aus")


## G8: zusätzliche Passanten nahe der Spielfigur (wie spawnExtra im Hauptspiel)
func _c_people(a: Array) -> Variant:
	if world.pedestrians == null:
		return "keine Passanten"
	var n := clampi(int(_arg(a, 0, "5")), 1, 40)
	var p: Vector3 = world.player.global_position
	var made: int = world.pedestrians.spawn_extra(n, p.x, p.z, _arg(a, 1))
	return "%d Passanten erzeugt (bis zur nächsten Änderung der Grafikoption „Passanten“)" % made
