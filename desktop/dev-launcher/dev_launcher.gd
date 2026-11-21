extends Control
## IT Company Simulator – ENTWICKLERFENSTER (DEV-Version, ITCS_DEV.exe)
##
## Läuft als ITCS_DEV.pck in der Godot-Laufzeit ITCS_DEV.exe (signiert bzw. über Reputation zugelassen – eigene,
## unsignierte EXE-Dateien blockiert Smart App Control). Ablauf:
##   1. dev.json neben der EXE lesen (Projektordner, Node-Laufzeit) – erzeugt von scripts/build-dev.mjs
##   2. DEV-Supervisor starten: node scripts/dev-supervisor.mjs --parent-pid=<dieses Fenster> …
##      Der Supervisor baut den DEV-Kern, startet Vite, den Spielkern (lokale Schnittstelle) und das Spielfenster,
##      prüft die Verbindungen und schreibt Protokolle. Geht dieses Fenster verloren (Absturz, Task-Manager), räumt er
##      selbst auf.
##   3. Status jede Sekunde abfragen und anzeigen (Dienste, Prüfungen, Meldungen, Protokoll)
##   4. Schließen: Supervisor beendet Spielfenster → Kern (speichert) → Godot-Welt → Vite, sichert die Protokolle;
##      erst danach schließt sich das Fenster. Es bleiben keine Hintergrundprozesse zurück.
##
## Befehle (nach „--“): --selftest [--data=DIR]   headless: starten, prüfen, beenden, Rückstände prüfen
##                      --repo=DIR --node=EXE     statt dev.json
##                      --no-window              Spielfenster nicht automatisch öffnen
##                      --godot-world            Godot-Welt (godot/) zusätzlich starten

const TITLE := "IT Company Simulator – DEV"
const STATE_COLORS := {
	"läuft": Color("3fb950"), "startet": Color("d29922"), "getrennt": Color("d29922"), "aus": Color("6e7681"),
	"beendet": Color("6e7681"), "fehler": Color("f85149"), "abgestürzt": Color("f85149"),
}
const SERVICES := ["vite", "core", "ui", "godot"]

var args := PackedStringArray()
var headless := false
var repo := ""
var node := ""
var key := ""
var status_port := 0
var sup_pid := -1
var base := ""
var last: Dictionary = {}
var closing := false
var polling := false
var sup_lost := false

# Oberfläche
var _phase: Label
var _rows := {}
var _checks: VBoxContainer
var _messages: RichTextLabel
var _log: TextEdit
var _toast: Label
var _file_dialog: FileDialog
var _confirm: ConfirmationDialog
var _confirm_action := ""


func _ready() -> void:
	args = OS.get_cmdline_user_args()
	headless = DisplayServer.get_name() == "headless"
	get_tree().set_auto_accept_quit(false)
	_read_config()
	if not headless:
		_build_ui()
		DisplayServer.window_set_title(TITLE)
		DisplayServer.window_set_min_size(Vector2i(760, 520))
	await get_tree().process_frame
	if has("--selftest"):
		get_tree().quit(await selftest())
		return
	if not _start_supervisor():
		return
	var t := Timer.new()
	t.wait_time = 1.0
	t.autostart = true
	t.timeout.connect(_poll)
	add_child(t)
	_poll()


func has(a: String) -> bool:
	return a in args


func arg_value(prefix: String, fallback := "") -> String:
	for a in args:
		if a.begins_with(prefix + "="):
			return a.substr(prefix.length() + 1)
	return fallback


## ---------------------------------------------------------------- Konfiguration (dev.json)
func _read_config() -> void:
	var exe_dir := OS.get_executable_path().get_base_dir()
	var cfg: Variant = JSON.parse_string(FileAccess.get_file_as_string(exe_dir.path_join("dev.json")))
	var d: Dictionary = cfg if cfg is Dictionary else {}
	repo = arg_value("--repo", str(d.get("repo", "")))
	if repo == "" and OS.has_feature("editor"):
		# im Godot-Editor gestartet: Projektordner = zwei Ebenen über desktop/dev-launcher
		repo = ProjectSettings.globalize_path("res://").path_join("../..").simplify_path()
	node = arg_value("--node", str(d.get("node", "")))
	if node != "" and node.is_relative_path():
		node = exe_dir.path_join(node)
	if node == "":
		node = OS.get_environment("ITCS_NODE")


func _start_supervisor() -> bool:
	var script := repo.path_join("scripts/dev-supervisor.mjs")
	if repo == "" or not FileAccess.file_exists(script):
		_fatal("Projektordner nicht gefunden (%s).\nITCS_DEV.exe mit „npm run build:dev“ neu erzeugen – dev.json zeigt auf den Projektordner." % script)
		return false
	if node == "" or not FileAccess.file_exists(node):
		_fatal("Node-Laufzeit nicht gefunden (%s).\nITCS_DEV.exe mit „npm run build:dev“ neu erzeugen (kopiert node.exe nach node\\)." % node)
		return false
	key = Crypto.new().generate_random_bytes(12).hex_encode()
	status_port = free_port(47890)
	base = "http://127.0.0.1:%d" % status_port
	var a := [script, "--repo=" + repo, "--parent-pid=%d" % OS.get_process_id(), "--status-port=%d" % status_port, "--key=" + key]
	if has("--no-window") or headless:
		a.append("--no-window")
	if has("--godot-world"):
		a.append("--godot-world")
	var data := arg_value("--data")
	if data != "":
		a.append("--data=" + data)
	sup_pid = OS.create_process(node, a, false)
	if sup_pid <= 0:
		_fatal("Der Entwicklungsserver (DEV-Supervisor) konnte nicht gestartet werden.\n%s %s" % [node, script])
		return false
	_say("Entwicklungsserver gestartet (PID %d) …" % sup_pid)
	return true


static func free_port(preferred: int) -> int:
	var s := TCPServer.new()
	if s.listen(preferred, "127.0.0.1") == OK:
		s.stop()
		return preferred
	for i in 50:
		var p := 49152 + randi() % 15000
		if s.listen(p, "127.0.0.1") == OK:
			s.stop()
			return p
	return preferred


## ---------------------------------------------------------------- HTTP
func http(url: String, method := HTTPClient.METHOD_GET, timeout := 5.0, body := "") -> Dictionary:
	var r := HTTPRequest.new()
	r.timeout = timeout
	r.use_threads = true
	add_child(r)
	var res: Array = []
	r.request_completed.connect(func(result: int, code: int, _h: PackedStringArray, b: PackedByteArray) -> void:
		res.append_array([result, code, b]))
	var err := r.request(url, PackedStringArray(["X-ITCS-Key: " + key]), method, body)
	if err != OK:
		r.queue_free()
		return {"ok": false, "code": 0, "json": null, "error": error_string(err)}
	while res.is_empty():
		await get_tree().process_frame
	r.queue_free()
	var text := (res[2] as PackedByteArray).get_string_from_utf8()
	var json: Variant = JSON.parse_string(text) if text != "" else null
	var ok: bool = res[0] == HTTPRequest.RESULT_SUCCESS and int(res[1]) >= 200 and int(res[1]) < 300
	return {"ok": ok, "code": int(res[1]), "json": json, "error": "" if ok else ("keine Verbindung" if res[0] != HTTPRequest.RESULT_SUCCESS else "HTTP %d" % res[1])}


func action(name: String, query := "", timeout := 90.0) -> Dictionary:
	_say("%s …" % name)
	var r := await http("%s/action/%s%s" % [base, name, query], HTTPClient.METHOD_POST, timeout)
	var j: Variant = r.json
	var text: String = str(j.get("result", j.get("error", ""))) if j is Dictionary else str(r.error)
	_say(("✔ " if r.ok else "✖ ") + text)
	return r


## ---------------------------------------------------------------- Status
func _poll() -> void:
	if polling or closing or sup_pid <= 0:
		return
	polling = true
	var r := await http(base + "/status", HTTPClient.METHOD_GET, 2.0)
	polling = false
	if r.ok and r.json is Dictionary:
		last = r.json
		sup_lost = false
		_render()
	elif not OS.is_process_running(sup_pid) and not closing and not sup_lost:
		sup_lost = true
		_render_lost()


func _render() -> void:
	if headless:
		return
	_phase.text = "Version %s · %s · Projekt %s" % [last.get("version", "?"), last.get("phase", ""), last.get("repo", "")]
	var svcs: Dictionary = last.get("services", {})
	var problems: PackedStringArray = []
	for id in SERVICES:
		var s: Dictionary = svcs.get(id, {})
		var row: Dictionary = _rows[id]
		var state := str(s.get("state", "aus"))
		(row.dot as Label).modulate = STATE_COLORS.get(state, Color.WHITE)
		(row.state as Label).text = state
		var detail := ""
		if int(s.get("port", 0)) > 0:
			detail += "Port %d  " % int(s.port)
		if int(s.get("pid", 0)) > 0:
			detail += "PID %d  " % int(s.pid)
		if id == "core" and state == "läuft":
			detail += "Clients %d (Spielfenster %d)  %s" % [int(s.get("clients", 0)), int(s.get("uiClients", 0)), str(s.get("flavor", ""))]
		if int(s.get("restarts", 0)) > 0:
			detail += "  Neustarts %d" % int(s.restarts)
		(row.detail as Label).text = detail
		if str(s.get("message", "")) != "" and state in ["fehler", "abgestürzt"]:
			problems.append("[color=#f85149][b]%s:[/b][/color] %s" % [s.get("name", id), str(s.message)])
	for c in _checks.get_children():
		c.queue_free()
	for c in last.get("checks", []):
		var l := Label.new()
		l.text = ("✔ " if c.get("ok", false) else "✖ ") + str(c.get("text", ""))
		l.modulate = Color("7ee787") if c.get("ok", false) else Color("ff7b72")
		l.add_theme_font_size_override("font_size", 12)
		_checks.add_child(l)
	_messages.text = "\n\n".join(problems) if problems.size() else "[color=#7d8b99]Keine Fehler. Protokolle: %s[/color]" % str(last.get("logsDir", ""))
	var lines: Array = last.get("log", [])
	var text := "\n".join(PackedStringArray(lines))
	if _log.text != text:
		_log.text = text
		_log.scroll_vertical = _log.get_line_count()


func _render_lost() -> void:
	var text := "Der Entwicklungsserver (DEV-Supervisor) wurde unerwartet beendet.\nVite, Spielkern und Spielfenster wurden dabei – soweit möglich – mit beendet.\nProtokoll: %s\nMit „Neu starten“ wird alles neu gestartet." % str(last.get("logsDir", "%APPDATA%\\ITCompanySimulator-DEV\\logs"))
	if headless:
		print("DEVLAUNCHER " + text)
		return
	_messages.text = "[color=#f85149][b]Entwicklungsserver beendet[/b][/color]\n" + text
	for id in SERVICES:
		(_rows[id].state as Label).text = "?"
		(_rows[id].dot as Label).modulate = STATE_COLORS["aus"]


## ---------------------------------------------------------------- Oberfläche
func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color("0d1117")
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var root := VBoxContainer.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.offset_left = 18
	root.offset_right = -18
	root.offset_top = 14
	root.offset_bottom = -12
	root.add_theme_constant_override("separation", 8)
	add_child(root)

	var head := HBoxContainer.new()
	var title := Label.new()
	title.text = "IT Company Simulator"
	title.add_theme_font_size_override("font_size", 22)
	head.add_child(title)
	var badge := Label.new()
	badge.text = "  DEV  "
	badge.add_theme_color_override("font_color", Color("111111"))
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color("ffb020")
	sb.set_corner_radius_all(4)
	badge.add_theme_stylebox_override("normal", sb)
	badge.add_theme_font_size_override("font_size", 13)
	badge.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	head.add_child(badge)
	root.add_child(head)
	_phase = Label.new()
	_phase.modulate = Color(0.6, 0.68, 0.76)
	_phase.add_theme_font_size_override("font_size", 12)
	_phase.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_phase.text = "Start …"
	root.add_child(_phase)

	# Dienste
	var grid := GridContainer.new()
	grid.columns = 5
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 4)
	root.add_child(grid)
	var names := {"vite": "Vite (Oberfläche, Hot Reload)", "core": "Spielkern (lokale Schnittstelle)", "ui": "Spielfenster", "godot": "Godot-Welt (optional)"}
	var buttons := {
		"vite": [["Neu starten", func() -> void: await action("restart-vite")]],
		"core": [["Neu starten", func() -> void: await action("restart-core")]],
		"ui": [["Öffnen", func() -> void: await action("open-ui")], ["Schließen", func() -> void: await action("close-ui")]],
		"godot": [["Starten", func() -> void: await action("start-godot")], ["Beenden", func() -> void: await action("stop-godot")]],
	}
	for id in SERVICES:
		var dot := Label.new()
		dot.text = "●"
		dot.modulate = STATE_COLORS["aus"]
		var nm := Label.new()
		nm.text = names[id]
		nm.custom_minimum_size = Vector2(230, 0)
		var state := Label.new()
		state.custom_minimum_size = Vector2(90, 0)
		state.text = "…"
		var detail := Label.new()
		detail.modulate = Color(0.6, 0.68, 0.76)
		detail.add_theme_font_size_override("font_size", 12)
		detail.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var bx := HBoxContainer.new()
		for b in buttons[id]:
			bx.add_child(_button(b[0], b[1]))
		for c in [dot, nm, state, detail, bx]:
			grid.add_child(c)
		_rows[id] = {"dot": dot, "state": state, "detail": detail}

	# Aktionen
	var bar := HFlowContainer.new()
	bar.add_theme_constant_override("h_separation", 6)
	bar.add_theme_constant_override("v_separation", 6)
	bar.add_child(_button("Verbindungen prüfen", func() -> void: await action("verify")))
	bar.add_child(_button("Protokolle öffnen", func() -> void: OS.shell_open(str(last.get("logsDir", "")))))
	bar.add_child(_button("Test-Spielstände", func() -> void: OS.shell_open(str(last.get("dataDir", "")).path_join("saves"))))
	bar.add_child(_button("Test-Spielstand exportieren", _export_save))
	bar.add_child(_button("Spielstand importieren …", func() -> void: _file_dialog.popup_centered_ratio(0.7)))
	bar.add_child(_button("→ an Release übergeben", func() -> void: _ask("save-to-release", "Den aktuellen Test-Spielstand an die Release-Version (ITCS.exe) übergeben?\n\nEr liegt dann in %APPDATA%\\ITCompanySimulator\\saves\\import und wird beim nächsten Start von ITCS.exe übernommen. Der bisherige reguläre Spielstand bleibt als Sicherung (slot-1.json.bak1) erhalten.")))
	bar.add_child(_button("← regulären Spielstand laden", func() -> void: _ask("save-from-release", "Den regulären Spielstand (Release) in die DEV-Version laden?\n\nDer aktuelle Test-Spielstand bleibt als Sicherung (.bak1) erhalten. Der reguläre Spielstand selbst wird nicht verändert.")))
	var quit := _button("Beenden", func() -> void: _close())
	quit.add_theme_color_override("font_color", Color("ffb020"))
	bar.add_child(quit)
	root.add_child(bar)

	# Prüfungen und Meldungen
	var mid := HBoxContainer.new()
	mid.add_theme_constant_override("separation", 14)
	mid.custom_minimum_size = Vector2(0, 150)
	var cbox := VBoxContainer.new()
	cbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cbox.add_child(_caption("Verbindungsprüfung"))
	_checks = VBoxContainer.new()
	_checks.add_theme_constant_override("separation", 0)
	cbox.add_child(_checks)
	mid.add_child(cbox)
	var mbox := VBoxContainer.new()
	mbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mbox.add_child(_caption("Meldungen"))
	_messages = RichTextLabel.new()
	_messages.bbcode_enabled = true
	_messages.selection_enabled = true
	_messages.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_messages.add_theme_font_size_override("normal_font_size", 12)
	_messages.add_theme_font_size_override("bold_font_size", 12)
	mbox.add_child(_messages)
	mid.add_child(mbox)
	root.add_child(mid)

	root.add_child(_caption("Protokoll (Supervisor) – vollständig unter „Protokolle öffnen“"))
	_log = TextEdit.new()
	_log.editable = false
	_log.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_log.add_theme_font_size_override("font_size", 12)
	_log.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	root.add_child(_log)
	_toast = Label.new()
	_toast.modulate = Color(0.75, 0.82, 0.9)
	_toast.add_theme_font_size_override("font_size", 12)
	_toast.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	root.add_child(_toast)

	_file_dialog = FileDialog.new()
	_file_dialog.access = FileDialog.ACCESS_FILESYSTEM
	_file_dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	_file_dialog.filters = PackedStringArray(["*.json ; Spielstände"])
	_file_dialog.title = "Spielstand importieren (ersetzt den Test-Spielstand, Sicherung bleibt)"
	_file_dialog.use_native_dialog = true
	_file_dialog.file_selected.connect(func(path: String) -> void: await action("import-save", "?file=" + path.uri_encode()))
	add_child(_file_dialog)
	_confirm = ConfirmationDialog.new()
	_confirm.ok_button_text = "Ja"
	_confirm.cancel_button_text = "Abbrechen"
	_confirm.confirmed.connect(func() -> void: await action(_confirm_action))
	add_child(_confirm)


func _export_save() -> void:
	var r := await action("export-save")
	if r.ok and r.json is Dictionary:
		OS.shell_open(str((r.json as Dictionary).get("result", "")).get_base_dir())


func _button(text: String, fn: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.pressed.connect(fn)
	return b


func _caption(text: String) -> Label:
	var l := Label.new()
	l.text = text.to_upper()
	l.modulate = Color(0.49, 0.55, 0.6)
	l.add_theme_font_size_override("font_size", 11)
	return l


func _ask(act: String, text: String) -> void:
	_confirm_action = act
	_confirm.dialog_text = text
	_confirm.popup_centered()


func _say(text: String) -> void:
	print("DEVLAUNCHER " + text)
	if _toast:
		_toast.text = text


func _fatal(text: String) -> void:
	_say("FEHLER " + text)
	if _messages:
		_messages.text = "[color=#f85149][b]Start nicht möglich[/b][/color]\n" + text


## ---------------------------------------------------------------- Beenden
func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		_close()


func _close() -> void:
	if closing:
		return
	closing = true
	_say("Wird beendet: Spielfenster, Spielkern (speichert), Vite … Protokolle werden gesichert.")
	await stop_supervisor()
	get_tree().quit(0)


func stop_supervisor() -> bool:
	if sup_pid <= 0 or not OS.is_process_running(sup_pid):
		return true
	await http(base + "/action/shutdown", HTTPClient.METHOD_POST, 3.0)
	for i in 300:
		if not OS.is_process_running(sup_pid):
			return true
		await get_tree().create_timer(0.1).timeout
	# reagiert nicht: Supervisor samt Unterprozessen beenden
	OS.execute("taskkill.exe", ["/PID", str(sup_pid), "/T", "/F"], [], false)
	return not OS.is_process_running(sup_pid)


## ---------------------------------------------------------------- Selbsttest (headless)
func selftest() -> int:
	var fails := 0
	var results: Array[bool] = []
	var c := func(ok: bool, text: String) -> void:
		print(("DEVLAUNCHER ok     " if ok else "DEVLAUNCHER FEHLER ") + text)
		results.append(ok)
	c.call(FileAccess.file_exists(repo.path_join("scripts/dev-supervisor.mjs")), "Projektordner aus dev.json: %s" % repo)
	c.call(FileAccess.file_exists(node), "Node-Laufzeit: %s" % node)
	if not has("--data"):
		args.append("--data=" + OS.get_user_data_dir().path_join("selbsttest-dev"))
	if _start_supervisor():
		var ready := false
		for i in 600:
			var r := await http(base + "/status", HTTPClient.METHOD_GET, 2.0)
			if r.ok and r.json is Dictionary:
				last = r.json
				if str(last.get("phase", "")) in ["bereit", "Fehler beim Start"]:
					ready = true
					break
			await get_tree().create_timer(0.25).timeout
		c.call(ready and last.get("phase", "") == "bereit", "Entwicklungsumgebung bereit (Phase %s)" % last.get("phase", "?"))
		var svcs: Dictionary = last.get("services", {})
		for id in ["vite", "core"]:
			c.call((svcs.get(id, {}) as Dictionary).get("state", "") == "läuft", "%s: %s" % [(svcs.get(id, {}) as Dictionary).get("name", id), (svcs.get(id, {}) as Dictionary).get("state", "?")])
		for chk in last.get("checks", []):
			c.call(chk.get("ok", false), "Prüfung: " + str(chk.get("text", "")))
		var deny := await http(base + "/status?key=falsch", HTTPClient.METHOD_GET, 2.0)
		c.call(deny.code == 401, "Status-Schnittstelle weist falschen Schlüssel ab (HTTP %d)" % deny.code)
		var pids: Array[int] = [int((svcs.get("vite", {}) as Dictionary).get("pid", 0)), int((svcs.get("core", {}) as Dictionary).get("pid", 0))]
		var stopped := await stop_supervisor()
		c.call(stopped, "Entwicklungsserver sauber beendet")
		var left: PackedStringArray = []
		for p in pids:
			if p > 0 and _pid_alive(p):
				left.append(str(p))
		c.call(left.is_empty(), "Vite und Spielkern beendet – keine Hintergrundprozesse (%s)" % (", ".join(left) if left.size() else "keine übrig"))
	for ok in results:
		if not ok:
			fails += 1
	print("DEVLAUNCHER SELFTEST OK" if fails == 0 else "DEVLAUNCHER SELFTEST FEHLER (%d)" % fails)
	return 0 if fails == 0 else 1


## Läuft ein (nicht selbst gestarteter) Prozess noch? OS.is_process_running kennt nur eigene Kindprozesse.
static func _pid_alive(pid: int) -> bool:
	var out: Array = []
	OS.execute("tasklist.exe", ["/FI", "PID eq %d" % pid, "/FO", "CSV", "/NH"], out, true)
	return out.size() > 0 and ("\"%d\"" % pid) in str(out[0])
