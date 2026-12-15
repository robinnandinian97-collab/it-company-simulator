class_name GameMenu
extends Control
## Menüs der Godot-Welt (G5a), nach src/ui/Menus.ts:
##   Hauptmenü   Fortsetzen · Neues Spiel (mit Rückfrage, Kern legt vorher eine Sicherung an) · Einstellungen ·
##               Grafik · Steuerung · Beenden
##   Pause (Esc) Weiterspielen · Speichern · Einstellungen · Grafik · Steuerung · Hauptmenü · Spiel beenden
##   Einstellungen  Maus, Sichtfeld, Y invertieren, Kopfbewegung, Lautstärke, Raumklang, Leistungsanzeige,
##               Spieltempo – sofort wirksam. Wie im Hauptspiel gehören sie nicht zum Spielstand, sondern gelten je PC:
##               gespeichert in user://einstellungen.cfg; nur das Spieltempo geht an die Uhr des Kerns
##               (core.setTimeScale), die Leistungsanzeige ist die Option „FPS-Anzeige“ des Grafikmenüs.
## Die Uhr steht, solange ein Menü offen ist (Maus frei → world_main meldet „nicht spielen“).

## G5e: „Charakter anpassen“ im Pausemenü
signal avatar_requested
signal resumed
signal graphics_requested
signal quit_requested
## Hauptmenü → neues Spiel wurde im Kern angelegt
signal new_game_started

const NEW_GAME_CONFIRM := "neues-spiel"

var screen := ""             ## "" (zu) | main | pause | settings | controls | confirm
var _back := ""              ## Rücksprung aus Einstellungen/Steuerung
var _panel: PanelContainer
var _body: VBoxContainer
var _dim: ColorRect
var _confirm_cb: Callable
const SETTINGS_PATH := "user://einstellungen.cfg"
## Standardwerte wie src/state/settings.ts (DEFAULT_SETTINGS)
const DEFAULTS := {"mouseSensitivity": 1.0, "invertY": false, "fov": 75.0, "headBob": true, "volume": 0.7, "ambience": true}
var settings := DEFAULTS.duplicate()
## Speicherort (Tests: "" = nicht speichern)
var settings_path := SETTINGS_PATH
## Grafikeinstellungen (Leistungsanzeige = FPS-Anzeige des Grafikmenüs)
var gfx: GraphicsSettings
## Kernaufruf (world_main.core_call: mit Kern oder Testersatz)
var core_call: Callable
## Einstellungen sofort lokal anwenden (Spieler, Leistungsanzeige, Lautstärke)
var apply_local: Callable


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	theme = UiStyle.theme()
	mouse_filter = Control.MOUSE_FILTER_STOP
	_dim = ColorRect.new()
	_dim.color = Color(0.02, 0.03, 0.05, 0.62)
	_dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(_dim)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)
	_panel = PanelContainer.new()
	_panel.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID.lerp(UiStyle.PANEL, 0.3), 14, UiStyle.BORDER_STRONG, 26.0))
	_panel.custom_minimum_size = Vector2(440, 0)
	center.add_child(_panel)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 10)
	_panel.add_child(_body)
	visible = false


## Fokus erst im nächsten Bild setzen – nur, wenn die Schaltfläche dann noch angezeigt wird
func _focus_later(c: Control) -> void:
	if is_instance_valid(c) and c.is_inside_tree() and c.is_visible_in_tree():
		c.grab_focus()


func is_open() -> bool:
	return visible


func open_main() -> void:
	_show("main")


func open_pause() -> void:
	_show("pause")


func close() -> void:
	screen = ""
	visible = false


## Esc im Menü: Unterseite → zurück, Pause → weiter, Hauptmenü bleibt
func back() -> void:
	match screen:
		"settings", "controls":
			_show(_back)
		"confirm":
			_show(_back)
		"pause":
			resume()


func resume() -> void:
	close()
	resumed.emit()


func _clear() -> void:
	for c in _body.get_children():
		_body.remove_child(c)
		c.queue_free()


func _title(text: String, sub := "") -> void:
	_body.add_child(UiStyle.label(text, 26, Color.WHITE))
	if sub != "":
		var s := UiStyle.label(sub, 13, UiStyle.MUTED)
		s.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		s.custom_minimum_size.x = 400
		_body.add_child(s)
	_body.add_child(HSeparator.new())


func _btn(text: String, cb: Callable, kind := "", disabled := false) -> Button:
	var b := UiStyle.button(text, cb, kind)
	b.custom_minimum_size = Vector2(0, 40)
	b.disabled = disabled
	b.name = text.replace(" ", "_").replace("…", "").replace("▶", "").strip_edges()
	_body.add_child(b)
	return b


func _show(name_: String) -> void:
	if name_ in ["main", "pause"]:
		_back = name_
	screen = name_
	visible = true
	_clear()
	match name_:
		"main":
			_main()
		"pause":
			_pause()
		"settings":
			_settings()
		"controls":
			_controls()
	# Fokus auf die erste Schaltfläche (Tastatur/Controller)
	for c in _body.get_children():
		if c is Button and not (c as Button).disabled:
			_focus_later.call_deferred(c)
			break


## Spielstand-Zeile wie im Hauptspiel: „Montag, Tag 3 · 12.345,00 € · Spielzeit 1 Std. 4 Min.“
func save_info() -> String:
	var s: Dictionary = CoreClient.state
	if not CoreClient.online or s.is_empty():
		return CoreClient.status_text
	var t: Dictionary = s.get("time", {})
	var day := int(t.get("day", 1))
	return "%s · %s, Tag %d · %s · Spielzeit %s" % [str(s.get("company", {}).get("name", "")), UiStyle.weekday(day), day, CoreClient.format_money(float(s.get("company", {}).get("money", 0.0))), UiStyle.play_time(float(s.get("playTimeSec", 0.0)))]


func _main() -> void:
	var brand := HBoxContainer.new()
	brand.add_theme_constant_override("separation", 14)
	var mark := PanelContainer.new()
	mark.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.ACCENT, 10, UiStyle.ACCENT.lightened(0.3), 0.0))
	mark.custom_minimum_size = Vector2(54, 54)
	var n := UiStyle.label("N", 30, Color.WHITE)
	n.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	n.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	mark.add_child(n)
	brand.add_child(mark)
	var names := VBoxContainer.new()
	names.add_child(UiStyle.label("IT Company Simulator", 28, Color.WHITE))
	names.add_child(UiStyle.label("Gründe dein eigenes IT-Systemhaus.", 14, UiStyle.MUTED))
	brand.add_child(names)
	_body.add_child(brand)
	_body.add_child(HSeparator.new())
	var online := CoreClient.online
	_btn("▶  Fortsetzen" if online else "▶  Ohne Spielkern weiter (Testwelt)", resume, "primary")
	_btn("+  Neues Spiel", _ask_new_game, "", not online)
	_btn("Einstellungen", func() -> void: _show("settings"))
	_btn("Grafik …", func() -> void: graphics_requested.emit())
	_btn("Steuerung", func() -> void: _show("controls"))
	_btn("Beenden", func() -> void: quit_requested.emit(), "ghost")
	var info := UiStyle.label(save_info(), 12, UiStyle.MUTED if online else UiStyle.WARN)
	info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	info.custom_minimum_size.x = 400
	info.name = "Spielstand"
	_body.add_child(info)


func _pause() -> void:
	_title("Pause", save_info())
	_btn("▶  Weiterspielen", resume, "primary")
	_btn("Spiel speichern", _save, "", not CoreClient.online)
	_btn("Spielstand exportieren …", func() -> void: _file_dialog(true), "", not CoreClient.online)
	_btn("Spielstand importieren …", func() -> void: _file_dialog(false), "", not CoreClient.online)
	_btn("Einstellungen", func() -> void: _show("settings"))
	_btn("Charakter anpassen", func() -> void: avatar_requested.emit(), "", not CoreClient.online)
	_btn("Grafik …", func() -> void: graphics_requested.emit())
	_btn("Steuerung", func() -> void: _show("controls"))
	_btn("Speichern & Hauptmenü", func() -> void:
		await _save()
		_show("main"))
	_btn("Spiel beenden", func() -> void: quit_requested.emit(), "ghost")


func _save() -> void:
	var r: Dictionary = await core_call.call("core.save", [])
	_notify("Spielstand gespeichert." if r.get("ok", false) else "Speichern fehlgeschlagen: %s" % r.get("error", ""), "success" if r.get("ok", false) else "error")


func _notify(text: String, kind: String) -> void:
	var w := get_parent()
	while w and not w.has_method("hud_toast"):
		w = w.get_parent()
	if w:
		w.hud_toast(text, kind, "")


## ---------------------------------------------------------------- Neues Spiel
func _ask_new_game() -> void:
	ask("Neues Spiel beginnen?", "Der aktuelle Spielstand wird ersetzt. Der Spielkern legt vorher eine Sicherung an (slot-1.json.bak1).", "Neues Spiel", true, _new_game)


func _new_game() -> void:
	var r: Dictionary = await core_call.call("core.newGame", [NEW_GAME_CONFIRM])
	if r.get("ok", false):
		_notify("Neues Spiel angelegt – willkommen bei Nexus IT Systems!", "success")
		close()
		new_game_started.emit()
		resumed.emit()
	else:
		_notify("Neues Spiel fehlgeschlagen: %s" % r.get("error", ""), "error")
		_show("main")


## Bestätigungsdialog im Menü (ersetzt das Fenster; Abbrechen kehrt zurück)
func ask(title: String, text: String, confirm_label: String, danger: bool, on_confirm: Callable) -> void:
	screen = "confirm"
	visible = true
	_clear()
	_title(title, text)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_END
	row.add_theme_constant_override("separation", 8)
	var cancel := UiStyle.button("Abbrechen", func() -> void: _show(_back))
	cancel.name = "Abbrechen"
	var ok := UiStyle.button(confirm_label, func() -> void: on_confirm.call(), "danger" if danger else "primary")
	ok.name = "Bestaetigen"
	row.add_child(cancel)
	row.add_child(ok)
	_body.add_child(row)
	_focus_later.call_deferred(cancel)


## ---------------------------------------------------------------- Einstellungen
func load_settings() -> void:
	settings = DEFAULTS.duplicate()
	if settings_path == "":
		return
	var cf := ConfigFile.new()
	if cf.load(settings_path) != OK:
		return
	for k in DEFAULTS.keys():
		settings[k] = cf.get_value("einstellungen", k, DEFAULTS[k])


func save_settings() -> void:
	if settings_path == "":
		return
	var cf := ConfigFile.new()
	for k in settings.keys():
		cf.set_value("einstellungen", k, settings[k])
	cf.save(settings_path)


## Einstellungen inkl. Spieltempo (Uhr des Kerns) und Leistungsanzeige (Grafikmenü)
func current_settings() -> Dictionary:
	var out := settings.duplicate()
	out["timeScale"] = int(CoreClient.clock.get("timeScale", 1)) if CoreClient.online else 1
	out["showFps"] = gfx != null and gfx.fps_anzeige == "an"
	return out


func change_setting(key: String, value: Variant) -> void:
	match key:
		"timeScale":
			var r: Dictionary = await core_call.call("core.setTimeScale", [int(value)])
			if not r.get("ok", false):
				_notify("Spieltempo nicht übernommen: %s" % r.get("error", ""), "warning")
		"showFps":
			if gfx:
				gfx.set_option("fps_anzeige", "an" if value else "aus")
				if settings_path != "":
					gfx.save_file()
		_:
			settings[key] = value
			save_settings()
	if apply_local.is_valid():
		apply_local.call(current_settings())


func _settings() -> void:
	_title("Einstellungen", "Änderungen gelten sofort und werden im Spielstand gespeichert. Grafik: eigenes Menü (F10).")
	var s := current_settings()
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 18)
	grid.add_theme_constant_override("v_separation", 10)
	_body.add_child(grid)
	_slider(grid, "Mausempfindlichkeit", "mouseSensitivity", float(s.get("mouseSensitivity", 1.0)), 0.2, 3.0, 0.05, func(v: float) -> String: return ("%.2f" % v).replace(".", ","))
	_slider(grid, "Sichtfeld (FOV)", "fov", float(s.get("fov", 75.0)), 60.0, 100.0, 1.0, func(v: float) -> String: return "%d°" % int(v))
	_toggle(grid, "Maus-Y invertieren", "invertY", bool(s.get("invertY", false)))
	_toggle(grid, "Kopfbewegung beim Gehen", "headBob", bool(s.get("headBob", true)))
	_slider(grid, "Lautstärke", "volume", float(s.get("volume", 0.7)), 0.0, 1.0, 0.05, func(v: float) -> String: return "%d %%" % int(round(v * 100.0)))
	_toggle(grid, "Raumklang (Server, Lüftung)", "ambience", bool(s.get("ambience", true)))
	_toggle(grid, "Leistungsanzeige (FPS, Draw Calls)", "showFps", bool(s.get("showFps", false)))
	grid.add_child(UiStyle.label("Spieltempo", 14, UiStyle.TEXT))
	var speed := OptionButton.new()
	speed.name = "timeScale"
	for item in [[1, "Normal (1 Min./Sek.)"], [2, "Schnell (×2)"], [4, "Sehr schnell (×4)"]]:
		speed.add_item(item[1], item[0])
	speed.select(speed.get_item_index(int(s.get("timeScale", 1))))
	speed.item_selected.connect(func(i: int) -> void: change_setting("timeScale", speed.get_item_id(i)))
	grid.add_child(speed)
	_btn("← Zurück", func() -> void: _show(_back))


func _slider(grid: GridContainer, text: String, key: String, value: float, lo: float, hi: float, step: float, fmt: Callable) -> void:
	var l := UiStyle.label("%s  %s" % [text, fmt.call(value)], 14, UiStyle.TEXT)
	grid.add_child(l)
	var sl := HSlider.new()
	sl.name = key
	sl.min_value = lo
	sl.max_value = hi
	sl.step = step
	sl.value = value
	sl.custom_minimum_size = Vector2(190, 22)
	sl.value_changed.connect(func(v: float) -> void: l.text = "%s  %s" % [text, fmt.call(v)])
	sl.drag_ended.connect(func(_changed: bool) -> void: change_setting(key, sl.value))
	grid.add_child(sl)


func _toggle(grid: GridContainer, text: String, key: String, value: bool) -> void:
	grid.add_child(UiStyle.label(text, 14, UiStyle.TEXT))
	var c := CheckButton.new()
	c.name = key
	c.button_pressed = value
	c.toggled.connect(func(on: bool) -> void: change_setting(key, on))
	grid.add_child(c)


## ---------------------------------------------------------------- Steuerung
const CONTROLS := [
	[["W", "A", "S", "D"], "Bewegen"], [["Maus"], "Umsehen"], [["Shift"], "Rennen"], [["Leertaste"], "Springen"],
	[["E"], "Interagieren, Tür, einsteigen/aussteigen"], [["F"], "Flugmodus (Ansicht)"], [["V"], "Ich-Perspektive / Third Person"],
	[["Q"], "Gegenstand ablegen"], [["I"], "Inventar (Gegenstände, Gewicht, Schnellzugriff)"], [["1–5"], "Schnellzugriff auswählen"],
	[["R"], "Ausgewählten Gegenstand benutzen"], [["M"], "Stadtplan (Klick setzt ein Ziel)"], [["N"], "Nächstes Fahrtziel"],
	[["H"], "Steuerungshilfe ein-/ausblenden"], [["F10"], "Grafikeinstellungen"], [["Esc"], "Pause / Fenster schließen"],
	[["Fahren: W / S"], "Gas / Bremse, rückwärts"], [["A / D"], "Lenken"], [["Leertaste"], "Handbremse"],
]


func _controls() -> void:
	_title("Steuerung", "Ich-Perspektive mit Tastatur und Maus – wie im Hauptspiel.")
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 16)
	grid.add_theme_constant_override("v_separation", 5)
	for row in CONTROLS:
		var keys := HBoxContainer.new()
		keys.add_theme_constant_override("separation", 4)
		for k in row[0]:
			keys.add_child(UiStyle.kbd(k, 13))
		grid.add_child(keys)
		grid.add_child(UiStyle.label(row[1], 14, UiStyle.TEXT))
	_body.add_child(grid)
	_btn("← Zurück", func() -> void: _show(_back))


## ---------------------------------------------------------------- Spielstand exportieren/importieren (G12)
## Wie in der Oberfläche des Hauptspiels: Export als JSON-Datei (Inhalt von core.exportSave), Import prüft und
## übernimmt der Kern (core.importSave – ältere Formate werden umgewandelt). Dateiauswahl mit dem Windows-Dialog.
func _file_dialog(save: bool) -> void:
	var fd := FileDialog.new()
	fd.use_native_dialog = true
	fd.access = FileDialog.ACCESS_FILESYSTEM
	fd.file_mode = FileDialog.FILE_MODE_SAVE_FILE if save else FileDialog.FILE_MODE_OPEN_FILE
	fd.filters = PackedStringArray(["*.json ; Spielstand (JSON)"])
	fd.current_dir = OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS)
	if save:
		fd.current_file = "IT-Company-Simulator-%s.json" % Time.get_date_string_from_system()
	fd.file_selected.connect(func(path: String) -> void:
		var err := ""
		if save:
			err = await export_save(path)
		else:
			err = await import_save(path)
		_notify(err if err != "" else ("Spielstand exportiert: %s" % path if save else "Spielstand importiert."), "error" if err != "" else "success")
		fd.queue_free())
	fd.canceled.connect(fd.queue_free)
	add_child(fd)
	fd.popup_centered()


## Spielstand in eine Datei schreiben; Rückgabe: Fehlertext oder ""
func export_save(path: String) -> String:
	var r: Dictionary = await core_call.call("core.exportSave", [])
	if not r.get("ok", false):
		return "Export fehlgeschlagen: %s" % r.get("error", "")
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		return "Datei kann nicht geschrieben werden: %s" % path
	f.store_string(JSON.stringify(r.value, " "))
	f.close()
	return ""


## Spielstand aus einer Datei übernehmen (der bisherige Stand bleibt als Sicherung im Kern); Rückgabe: Fehlertext oder ""
func import_save(path: String) -> String:
	if not FileAccess.file_exists(path):
		return "Datei nicht gefunden: %s" % path
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not data is Dictionary:
		return "Keine gültige Spielstand-Datei."
	var r: Dictionary = await core_call.call("core.importSave", [data])
	if not r.get("ok", false):
		return "Import fehlgeschlagen: %s" % r.get("error", "")
	return ""
