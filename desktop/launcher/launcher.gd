extends Control
## IT Company Simulator – Launcher (Phase 11)
##
## RELEASE-Version (ITCS.exe) – ohne Entwicklerfunktionen; die Entwicklerversion hat ein eigenes Fenster
## (desktop/dev-launcher, ITCS_DEV.exe) und eigene Spielstände (%APPDATA%\ITCompanySimulator-DEV).
##
## Läuft als ITCS.pck in der signierten Godot-Laufzeit (ITCS.exe). Eigene, unsignierte
## EXE-Dateien werden von Windows (Smart App Control) blockiert – daher besteht das Release nur aus signierten
## Programmen (Godot, Node) und Daten.
##
## Spielen (eine Anwendung): Updates prüfen → Spielkern (app\node\node.exe app\core\server.js, unsichtbar,
## ITCS_EXIT_WITH_UI=1) → Spielfenster. Seit G12 ist das Spielfenster die **Godot-Welt** (app\welt\welt.pck, gestartet
## mit dieser signierten Godot-Laufzeit, Verbindung zum Kern über --core-port/--core-token). Rückfall für eine Version:
## die Oberfläche im App-Fenster von Microsoft Edge (Three.js, vom Kern ausgeliefert) – mit „-- --web“, einer Datei
## web.txt neben der EXE oder automatisch, wenn die Welt fehlt. Danach beendet sich der Launcher. Schließt der Spieler
## das Spielfenster, speichert der Kern und beendet sich selbst. Ein verwaister Kern (Absturz) wird beim nächsten Start
## sauber beendet.
## Spielstände: %APPDATA%\ITCompanySimulator (überstehen Updates).
##
## Update-Feed latest.json: {"version", "url" (relativ zum Feed erlaubt), "sha256", "size"} – Quelle aus
## update.json {"feed": "https://…"}, --feed=URL oder ITCS_UPDATE_FEED. Paket wird geprüft (SHA-256), nach app.neu
## entpackt und erst dann gegen app getauscht. Ein neuer Launcher (ITCS.pck im Paket) wird nach dem
## Beenden getauscht.
##
## Befehle (nach „--“):  --check-update  --selftest [--data=DIR]  --install [--target=DIR] [--quiet] [--no-shortcuts]
##                       --feed=URL  --no-update  --no-ui  --root=DIR (Installationsordner, Tests)

const APP_NAME := "IT Company Simulator"
## Name bis Version 1.8 (Programmdateien hießen IT-Company-Simulator.exe/.pck) – beim Installieren aufgeräumt
const LEGACY_BASE := "IT-Company-Simulator"
## Programmname: aus der laufenden EXE abgeleitet (ITCS.exe → ITCS.pck), damit Umbenennungen nichts brechen
var BASE := "ITCS"
var EXE := "ITCS.exe"
var PCK := "ITCS.pck"

var args := PackedStringArray()
var root_dir := ""
var app_dir := ""
var data_dir := ""
var headless := false
var _status: Label
var _bar: ProgressBar
var _close: Button


func _ready() -> void:
	args = OS.get_cmdline_user_args()
	headless = DisplayServer.get_name() == "headless"
	var exe_dir := OS.get_executable_path().get_base_dir()
	var exe_base := OS.get_executable_path().get_file().get_basename().trim_suffix("_console")
	if FileAccess.file_exists(exe_dir.path_join(exe_base + ".pck")):
		BASE = exe_base
	EXE = BASE + ".exe"
	PCK = BASE + ".pck"
	root_dir = arg_value("--root", OS.get_executable_path().get_base_dir())
	app_dir = root_dir.path_join("app")
	var env_data := OS.get_environment("ITCS_DATA_DIR")
	data_dir = env_data if env_data != "" else OS.get_environment("APPDATA").path_join("ITCompanySimulator")
	_build_ui()
	await get_tree().process_frame
	var code := 0
	if has("--check-update"):
		var r := await check_and_apply_update()
		out("UPDATE " + r)
		code = 1 if r.begins_with("Fehler") else 0
	elif has("--selftest"):
		code = await selftest()
	elif has("--install"):
		code = install()
	else:
		code = await play()
	get_tree().quit(code)


func has(a: String) -> bool:
	return a in args


func arg_value(prefix: String, fallback := "") -> String:
	for a in args:
		if a.begins_with(prefix + "="):
			return a.substr(prefix.length() + 1)
	return fallback


func out(text: String) -> void:
	print(text)
	log_line("launcher", text)


func log_line(file: String, text: String) -> void:
	var dir := data_dir.path_join("logs")
	DirAccess.make_dir_recursive_absolute(dir)
	var path := dir.path_join(file + ".log")
	var f := FileAccess.open(path, FileAccess.READ_WRITE if FileAccess.file_exists(path) else FileAccess.WRITE)
	if f:
		f.seek_end()
		f.store_line("%s  %s" % [Time.get_datetime_string_from_system(false, true), text])


## ---------------------------------------------------------------- Startfenster
func _build_ui() -> void:
	if headless:
		return
	var bg := ColorRect.new()
	bg.color = Color("10161e")
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var box := VBoxContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	box.offset_left = 22
	box.offset_right = -22
	box.offset_top = 18
	box.offset_bottom = -14
	box.add_theme_constant_override("separation", 10)
	add_child(box)
	var title := Label.new()
	title.text = APP_NAME
	title.add_theme_font_size_override("font_size", 24)
	box.add_child(title)
	_status = Label.new()
	_status.text = "Start …"
	_status.modulate = Color(0.7, 0.78, 0.86)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	box.add_child(_status)
	_bar = ProgressBar.new()
	_bar.show_percentage = false
	_bar.custom_minimum_size = Vector2(0, 8)
	_bar.indeterminate = true
	box.add_child(_bar)
	_close = Button.new()
	_close.text = "Schließen"
	_close.visible = false
	_close.pressed.connect(func() -> void: get_tree().quit(1))
	box.add_child(_close)


func status(text: String, progress := -1.0) -> void:
	log_line("launcher", text)
	if _status:
		_status.text = text
		_bar.indeterminate = progress < 0.0
		if progress >= 0.0:
			_bar.value = progress * 100.0


## Fehler im Startfenster anzeigen und auf „Schließen“ warten
func fail(text: String) -> int:
	out("FEHLER " + text)
	if headless or _status == null:
		return 1
	DisplayServer.window_set_size(Vector2i(560, 240))
	_status.text = text + "\n\nProtokolle: " + data_dir.path_join("logs")
	_status.modulate = Color(1, 0.75, 0.7)
	_bar.visible = false
	_close.visible = true
	await _close.pressed
	return 1


## Frage im Startfenster mit zwei Knöpfen; Rückgabe 0 oder 1
func ask(text: String, a: String, b: String) -> int:
	DisplayServer.window_set_size(Vector2i(560, 230))
	_status.text = text
	_bar.visible = false
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	_status.get_parent().add_child(row)
	var picked: Array[int] = []
	for i in 2:
		var btn := Button.new()
		btn.text = [a, b][i]
		btn.custom_minimum_size = Vector2(0, 34)
		btn.pressed.connect(func() -> void: picked.append(i))
		row.add_child(btn)
	while picked.is_empty():
		await get_tree().process_frame
	row.queue_free()
	_bar.visible = true
	DisplayServer.window_set_size(Vector2i(480, 170))
	return picked[0]


## ---------------------------------------------------------------- HTTP
## Antwort: {ok, code, body, error}; mit file= wird in eine Datei geladen (Fortschritt über on_progress)
func http(url: String, method := HTTPClient.METHOD_GET, headers := PackedStringArray(), timeout := 5.0, file := "", on_progress := Callable()) -> Dictionary:
	var r := HTTPRequest.new()
	r.timeout = timeout
	r.use_threads = true
	r.download_file = file
	add_child(r)
	var res: Array = []
	# Lambdas fangen Variablen per Wert – das Array wird daher befüllt, nicht neu zugewiesen
	r.request_completed.connect(func(result: int, code: int, _h: PackedStringArray, body: PackedByteArray) -> void:
		res.append_array([result, code, body]))
	var err := r.request(url, headers, method, "")
	if err != OK:
		r.queue_free()
		return {"ok": false, "code": 0, "body": "", "error": "Anfrage nicht möglich (%s)" % error_string(err)}
	while res.is_empty():
		if on_progress.is_valid() and r.get_body_size() > 0:
			on_progress.call(float(r.get_downloaded_bytes()) / float(r.get_body_size()))
		await get_tree().process_frame
	r.queue_free()
	var ok: bool = res[0] == HTTPRequest.RESULT_SUCCESS and int(res[1]) >= 200 and int(res[1]) < 300
	var error := ""
	if res[0] != HTTPRequest.RESULT_SUCCESS:
		error = {HTTPRequest.RESULT_CANT_CONNECT: "keine Verbindung", HTTPRequest.RESULT_CANT_RESOLVE: "Adresse unbekannt", HTTPRequest.RESULT_TIMEOUT: "Zeitüberschreitung", HTTPRequest.RESULT_TLS_HANDSHAKE_ERROR: "TLS-Fehler", HTTPRequest.RESULT_CONNECTION_ERROR: "Verbindungsfehler"}.get(res[0], "Fehler %d" % res[0])
	elif not ok:
		error = "HTTP %d" % res[1]
	return {"ok": ok, "code": int(res[1]), "body": (res[2] as PackedByteArray).get_string_from_utf8(), "error": error}


func allowed_url(url: String) -> bool:
	return url.begins_with("https://") or url.begins_with("http://127.0.0.1:") or url.begins_with("http://127.0.0.1/") or url.begins_with("http://localhost")


static func resolve_url(base: String, rel: String) -> String:
	if rel.begins_with("https://") or rel.begins_with("http://"):
		return rel
	if rel.begins_with("/"):
		var scheme_end := base.find("://") + 3
		var host_end := base.find("/", scheme_end)
		return (base if host_end < 0 else base.substr(0, host_end)) + rel
	return base.substr(0, base.rfind("/") + 1) + rel


## ---------------------------------------------------------------- Updates
func current_version() -> String:
	var d: Variant = JSON.parse_string(FileAccess.get_file_as_string(app_dir.path_join("version.json")))
	return str(d.get("version", "0.0.0")) if d is Dictionary else "0.0.0"


func feed_url() -> String:
	var f := arg_value("--feed", OS.get_environment("ITCS_UPDATE_FEED"))
	if f != "":
		return f
	var d: Variant = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("update.json")))
	return str(d.get("feed", "")) if d is Dictionary else ""


## Versionsvergleich 1.8.0 < 1.10.0 (Zusätze wie -beta werden ignoriert)
static func newer(a: String, b: String) -> bool:
	var pa := a.get_slice("-", 0).get_slice("+", 0).split(".")
	var pb := b.get_slice("-", 0).get_slice("+", 0).split(".")
	for i in maxi(pa.size(), pb.size()):
		var x := int(pa[i]) if i < pa.size() else 0
		var y := int(pb[i]) if i < pb.size() else 0
		if x != y:
			return x > y
	return false


## Ergebnis: "aktuell …", "keine Quelle …", "installiert …", "Fehler: … – weiter mit …" (hält das Spiel nie auf)
func check_and_apply_update() -> String:
	var feed := feed_url()
	var current := current_version()
	if feed == "":
		return "keine Quelle (update.json) – Version %s" % current
	if not allowed_url(feed):
		return "Fehler: Update-Quelle muss https sein"
	status("Suche nach Updates …")
	var r := await http(feed)
	if not r.ok:
		return "Fehler: Update-Quelle nicht erreichbar (%s) – weiter mit %s" % [r.error, current]
	var info: Variant = JSON.parse_string(r.body)
	if not (info is Dictionary and info.has("version") and info.has("url") and info.has("sha256")):
		return "Fehler: Update-Feed unvollständig – weiter mit %s" % current
	var latest := str(info.version)
	if not newer(latest, current):
		return "aktuell %s" % current
	var pkg := resolve_url(feed, str(info.url))
	if not allowed_url(pkg):
		return "Fehler: Paketadresse muss https sein – weiter mit %s" % current
	var tmp := OS.get_user_data_dir().path_join("update-%s.zip" % latest)
	status("Update %s wird geladen …" % latest, 0.0)
	var d := await http(pkg, HTTPClient.METHOD_GET, PackedStringArray(), 600.0, tmp, func(p: float) -> void: status("Update %s wird geladen … %d %%" % [latest, int(p * 100)], p))
	if not d.ok:
		DirAccess.remove_absolute(tmp)
		return "Fehler: Download fehlgeschlagen (%s) – weiter mit %s" % [d.error, current]
	status("Update %s wird geprüft …" % latest)
	if sha256_file(tmp) != str(info.sha256).to_lower():
		DirAccess.remove_absolute(tmp)
		return "Fehler: Prüfsumme stimmt nicht – Update verworfen, weiter mit %s" % current
	status("Update %s wird installiert …" % latest)
	var err := apply_package(tmp, root_dir)
	DirAccess.remove_absolute(tmp)
	if err != "":
		return "Fehler: %s – weiter mit %s" % [err, current]
	return "installiert %s (vorher %s)" % [latest, current]


static func sha256_file(path: String) -> String:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return ""
	var ctx := HashingContext.new()
	ctx.start(HashingContext.HASH_SHA256)
	while f.get_position() < f.get_length():
		ctx.update(f.get_buffer(1 << 20))
	return ctx.finish().hex_encode()


## Paket (ZIP: app/…, optional ITCS.pck) nach target installieren. Rückgabe: "" oder Fehlertext.
func apply_package(zip_path: String, target: String) -> String:
	var z := ZIPReader.new()
	if z.open(zip_path) != OK:
		return "Paket nicht lesbar"
	var stage := target.path_join("app.neu")
	var old := target.path_join("app.alt")
	rm_rf(stage)
	DirAccess.make_dir_recursive_absolute(stage)
	var files := z.get_files()
	var n := 0
	for name in files:
		var p := name.replace("\\", "/").trim_prefix("./")
		if p.ends_with("/"):
			continue
		if p.begins_with("/") or ".." in p.split("/") or ":" in p:
			z.close()
			return "ungültiger Pfad im Paket: " + p
		var dest := ""
		if p.begins_with("app/"):
			dest = stage.path_join(p.substr(4))
		elif p == PCK or (p.ends_with(".pck") and not "/" in p):
			# Launcher im Paket – auch unter anderem Namen (z. B. nach einer Umbenennung) für diese Installation
			dest = target.path_join(PCK + ".neu")
		else:
			continue
		DirAccess.make_dir_recursive_absolute(dest.get_base_dir())
		var f := FileAccess.open(dest, FileAccess.WRITE)
		if f == null:
			z.close()
			return "kann nicht schreiben: " + dest
		f.store_buffer(z.read_file(name))
		f.close()
		n += 1
		if n % 20 == 0:
			status("Update wird installiert … %d/%d" % [n, files.size()], float(n) / files.size())
	z.close()
	if not FileAccess.file_exists(stage.path_join("version.json")):
		rm_rf(stage)
		return "Paket unvollständig (version.json fehlt)"
	rm_rf(old)
	if DirAccess.dir_exists_absolute(target.path_join("app")) and DirAccess.rename_absolute(target.path_join("app"), old) != OK:
		rm_rf(stage)
		return "alte Version ist in Benutzung (Spiel noch geöffnet?)"
	if DirAccess.rename_absolute(stage, target.path_join("app")) != OK:
		DirAccess.rename_absolute(old, target.path_join("app"))
		return "Tauschen fehlgeschlagen"
	rm_rf(old)
	_swap_launcher_later(target)
	return ""


## Neuen Launcher (.pck.neu) einsetzen, sobald dieser Prozess beendet ist (die laufende .pck ist geöffnet)
func _swap_launcher_later(target: String) -> void:
	var neu := target.path_join(PCK + ".neu")
	if not FileAccess.file_exists(neu):
		return
	var cur := target.path_join(PCK)
	if sha256_file(neu) == sha256_file(cur):
		DirAccess.remove_absolute(neu)
		return
	if target != OS.get_executable_path().get_base_dir():
		DirAccess.remove_absolute(cur)
		DirAccess.rename_absolute(neu, cur)
		return
	OS.create_process("cmd.exe", ["/c", "ping -n 3 127.0.0.1 >nul & move /y \"%s\" \"%s\"" % [neu.replace("/", "\\"), cur.replace("/", "\\")]], false)


static func rm_rf(path: String) -> void:
	if not DirAccess.dir_exists_absolute(path):
		return
	var d := DirAccess.open(path)
	if d == null:
		return
	d.include_hidden = true
	var files := d.get_files()
	var subs := d.get_directories()
	d = null
	for f in files:
		if DirAccess.remove_absolute(path.path_join(f)) != OK:
			FileAccess.set_read_only_attribute(path.path_join(f), false)
			DirAccess.remove_absolute(path.path_join(f))
	for sub in subs:
		rm_rf(path.path_join(sub))
	# Schreibgeschützte Ordner (z. B. aus OneDrive kopiert) lassen sich unter Windows nicht entfernen → Attribut weg.
	# Große Dateien (node.exe) löscht Windows teils verzögert – dann kurz wiederholen.
	FileAccess.set_read_only_attribute(path, false)
	for i in 20:
		if DirAccess.remove_absolute(path) == OK or not DirAccess.dir_exists_absolute(path):
			return
		OS.delay_msec(50)
	printerr("rm_rf: Ordner bleibt vorerst bestehen: " + path)


## ---------------------------------------------------------------- Spielkern, Oberfläche, Welt
class Session:
	var pid := -1
	var port := 0
	var token := ""
	var base := ""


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


## Ein vom letzten Mal verwaister Kern (Absturz der Welt) wird sauber beendet (speichert dabei)
func stop_orphan_core(dir: String) -> void:
	# (OS.is_process_running kennt unter Windows nur selbst gestartete Prozesse – daher Prüfung über /health)
	var info: Variant = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("core.json")))
	if not (info is Dictionary) or int(info.get("port", 0)) <= 0:
		return
	var base := "http://127.0.0.1:%d" % int(info.get("port", 0))
	var h := await http(base + "/health", HTTPClient.METHOD_GET, PackedStringArray(), 2.0)
	if not h.ok:
		return
	status("Vorherige Sitzung wird beendet …")
	var r := await http(base + "/shutdown", HTTPClient.METHOD_POST, PackedStringArray(["Authorization: Bearer " + str(info.get("token", ""))]), 3.0)
	log_line("launcher", "Verwaister Kern auf Port %d: %s" % [int(info.port), "beendet" if r.ok else r.error])
	for i in 40:
		await get_tree().create_timer(0.2).timeout
		if not (await http(base + "/health", HTTPClient.METHOD_GET, PackedStringArray(), 1.0)).ok:
			return


func start_core(dir: String) -> Session:
	var s := Session.new()
	s.port = free_port(47811)
	s.token = Crypto.new().generate_random_bytes(16).hex_encode()
	s.base = "http://127.0.0.1:%d" % s.port
	OS.set_environment("ITCS_PORT", str(s.port))
	OS.set_environment("ITCS_TOKEN", s.token)
	OS.set_environment("ITCS_UI_DIR", app_dir.path_join("ui").replace("/", "\\"))
	OS.set_environment("ITCS_DATA_DIR", dir.replace("/", "\\"))
	OS.set_environment("ITCS_LOG_FILE", dir.path_join("logs").path_join("kern.log").replace("/", "\\"))
	# Eine Anwendung (A7): Kern endet mit dem Spielfenster (Selbsttest: kürzere Wartezeit nach dem Schließen)
	OS.set_environment("ITCS_EXIT_WITH_UI", "1")
	OS.set_environment("ITCS_UI_GRACE_MS", "1500" if has("--selftest") else "8000")
	DirAccess.make_dir_recursive_absolute(dir.path_join("logs"))
	s.pid = OS.create_process(app_dir.path_join("node/node.exe"), [app_dir.path_join("core/server.js")], false)
	OS.set_environment("ITCS_TOKEN", "")
	if s.pid <= 0:
		return null
	for i in 150:
		if not OS.is_process_running(s.pid):
			return null
		var h := await http(s.base + "/health", HTTPClient.METHOD_GET, PackedStringArray(), 1.5)
		if h.ok and "\"ok\":true" in h.body:
			return s
		await get_tree().create_timer(0.2).timeout
	OS.kill(s.pid)
	return null


func stop_core(s: Session) -> void:
	if s == null or not OS.is_process_running(s.pid):
		return
	var r := await http(s.base + "/shutdown", HTTPClient.METHOD_POST, PackedStringArray(["Authorization: Bearer " + s.token]), 3.0)
	if not r.ok:
		log_line("launcher", "Kern beenden: %s" % r.error)
	for i in 80:
		if not OS.is_process_running(s.pid):
			return
		await get_tree().create_timer(0.1).timeout
	OS.kill(s.pid)


static func edge_path() -> String:
	for base in [OS.get_environment("ProgramFiles(x86)"), OS.get_environment("ProgramFiles"), OS.get_environment("LOCALAPPDATA")]:
		var p := str(base).path_join("Microsoft/Edge/Application/msedge.exe")
		if base != "" and FileAccess.file_exists(p):
			return p
	return ""


## G12: Spielfenster = Godot-Welt aus app\welt\welt.pck, gleiche Laufzeit wie der Launcher (signiert). Rückgabe: PID
## oder −1, wenn die Welt fehlt.
func world_pack() -> String:
	return app_dir.path_join("welt").path_join("welt.pck")


func use_web() -> bool:
	return has("--web") or FileAccess.file_exists(root_dir.path_join("web.txt")) or not FileAccess.file_exists(world_pack())


func open_world(s: Session) -> int:
	if not FileAccess.file_exists(world_pack()):
		return -1
	return OS.create_process(OS.get_executable_path(), ["--main-pack", world_pack().replace("/", "\\"), "--", "--core-port=%d" % s.port, "--core-token=%s" % s.token], false)


## Rückfall-Spielfenster: Edge-App-Fenster, InPrivate (keine Anmelde-/Sync-/Cookie-Dialoge), eigenes Profil (eigener Prozess).
## Schließen des Fensters trennt die Verbindung → der Kern speichert und beendet sich.
func open_ui(s: Session) -> int:
	var url := "%s/?core=%d#token=%s" % [s.base, s.port, s.token]
	var edge := edge_path()
	if edge == "":
		OS.shell_open(url)
		return -1
	var profile := OS.get_environment("LOCALAPPDATA").path_join("ITCompanySimulator").path_join("oberflaeche")
	return OS.create_process(edge, ["--app=" + url, "--user-data-dir=" + profile.replace("/", "\\"), "--inprivate", "--no-first-run", "--no-default-browser-check", "--window-size=1400,900"], false)


## Selbsttest: verbindet sich wie das Spielfenster (Rolle „ui“), meldet eine Spielerposition und trennt die Verbindung
## wie beim Schließen des Fensters. Rückgabe: {ok, welcome, error}
func fake_window(s: Session, pose: Array) -> Dictionary:
	var ws := WebSocketPeer.new()
	if ws.connect_to_url("ws://127.0.0.1:%d/ws" % s.port) != OK:
		return {"ok": false, "error": "keine Verbindung"}
	var sent := false
	var welcome := {}
	for i in 300:
		ws.poll()
		var st := ws.get_ready_state()
		if st == WebSocketPeer.STATE_OPEN and not sent:
			ws.send_text(JSON.stringify({"type": "hello", "role": "ui", "protocol": 1, "token": s.token}))
			sent = true
		while ws.get_available_packet_count() > 0:
			var m: Variant = JSON.parse_string(ws.get_packet().get_string_from_utf8())
			if m is Dictionary and m.get("type", "") == "welcome":
				welcome = m
		if not welcome.is_empty():
			break
		if st == WebSocketPeer.STATE_CLOSED:
			return {"ok": false, "error": "Verbindung geschlossen"}
		await get_tree().create_timer(0.02).timeout
	if welcome.is_empty():
		ws.close()
		return {"ok": false, "error": "keine Begrüßung"}
	ws.send_text(JSON.stringify({"type": "pose", "world": "web", "position": pose, "rotation": 1.25, "pitch": -0.1, "vehicleId": null}))
	for i in 10:
		ws.poll()
		await get_tree().create_timer(0.02).timeout
	ws.close()
	for i in 50:
		ws.poll()
		if ws.get_ready_state() == WebSocketPeer.STATE_CLOSED:
			break
		await get_tree().create_timer(0.02).timeout
	return {"ok": true, "welcome": welcome}


## ---------------------------------------------------------------- Spielen
func play() -> int:
	if not FileAccess.file_exists(app_dir.path_join("version.json")):
		return await fail("Installation unvollständig (app\\version.json fehlt). Bitte neu entpacken/installieren.")
	# Erster Start aus dem entpackten ZIP: installieren (Startmenü, Desktop) oder ohne Installation spielen
	var programs := OS.get_environment("LOCALAPPDATA").path_join("Programs").replace("\\", "/").to_lower()
	if not headless and not has("--no-install-prompt") and not root_dir.replace("\\", "/").to_lower().begins_with(programs) and not FileAccess.file_exists(root_dir.path_join("portabel.txt")):
		var choice := await ask("Installieren? Das Spiel wird nach %LOCALAPPDATA%\\Programs kopiert und erhält Verknüpfungen im Startmenü und auf dem Desktop.", "Installieren", "Ohne Installation spielen")
		if choice == 0:
			return install()
		var f := FileAccess.open(root_dir.path_join("portabel.txt"), FileAccess.WRITE)
		if f:
			f.store_line("Ohne Installation – Datei löschen, um beim nächsten Start wieder gefragt zu werden.")
	await stop_orphan_core(data_dir)
	if not has("--no-update"):
		var r := await check_and_apply_update()
		log_line("launcher", "Update: " + r)
		if r.begins_with("installiert"):
			status("Update installiert: " + r.trim_prefix("installiert "))
	status("Spielkern wird gestartet …")
	var s := await start_core(data_dir)
	if s == null:
		return await fail("Der Spielkern konnte nicht gestartet werden.")
	if has("--no-ui"):
		log_line("launcher", "gestartet ohne Spielfenster: Kern %d (Version %s)" % [s.pid, current_version()])
		return 0
	status("Spiel wird geöffnet …")
	var web := use_web()
	var ui_pid := open_ui(s) if web else open_world(s)
	# Warten, bis das Spielfenster beim Kern angemeldet ist – erst dann verschwindet das Startfenster
	var shown := false
	for i in 150:
		var h := await http(s.base + "/health", HTTPClient.METHOD_GET, PackedStringArray(), 1.0)
		if not h.ok:
			break
		var d: Variant = JSON.parse_string(h.body)
		if d is Dictionary and int(d.get("ui_clients", 0)) > 0:
			shown = true
			break
		await get_tree().create_timer(0.2).timeout
	if not shown and ui_pid > 0 and not OS.is_process_running(ui_pid):
		await stop_core(s)
		return await fail("Das Spielfenster konnte nicht geöffnet werden (%s)." % ("Microsoft Edge" if web else "Godot-Welt – Rückfall: Datei web.txt neben ITCS.exe anlegen"))
	log_line("launcher", "gestartet: Kern %d, Spielfenster %d (%s)%s (Version %s)" % [s.pid, ui_pid, "Browserfenster" if web else "Godot-Welt", "" if shown else " (noch nicht verbunden)", current_version()])
	return 0


## ---------------------------------------------------------------- Selbsttest (headless, Ausgabe auf der Konsole)
func selftest() -> int:
	var fails := 0
	var check := func(ok: bool, text: String) -> void:
		print(("SELFTEST ok     " if ok else "SELFTEST FEHLER ") + text)
	var results: Array[bool] = []
	var c := func(ok: bool, text: String) -> void:
		check.call(ok, text)
		results.append(ok)
	c.call(FileAccess.file_exists(app_dir.path_join("version.json")), "Version %s in %s" % [current_version(), app_dir])
	var dir := arg_value("--data", OS.get_user_data_dir().path_join("selbsttest"))
	var s := await start_core(dir)
	c.call(s != null, "Spielkern gestartet" + (" (Port %d)" % s.port if s else ""))
	if s:
		var h := await http(s.base + "/health")
		c.call(h.ok and "\"ui\":true" in h.body, "Kern liefert die Oberfläche aus")
		var page := await http(s.base + "/")
		c.call(page.ok and "<script" in page.body and "/assets/" in page.body, "Oberfläche (index.html) erreichbar")
		var rx := RegEx.create_from_string("/assets/[^\"']+\\.js")
		var m := rx.search(page.body)
		var js := await http(s.base + (m.get_string() if m else "/fehlt.js"))
		c.call(m != null and js.ok and js.body.length() > 1000, "Skript der Oberfläche geladen (%s)" % (m.get_string() if m else "-"))
		var trav := await http(s.base + "/..%2F..%2Fcore%2Fserver.js")
		c.call(trav.code == 404, "Pfade außerhalb der Oberfläche gesperrt (HTTP %d)" % trav.code)
		var deny := await http(s.base + "/shutdown", HTTPClient.METHOD_POST, PackedStringArray(["Authorization: Bearer falsch"]))
		c.call(deny.code == 401, "Beenden nur mit Token (HTTP %d)" % deny.code)
		c.call(FileAccess.file_exists(world_pack()) and not has("--web"), "G12: Spielfenster ist die Godot-Welt (app\\welt\\welt.pck)")
		# Spielfenster öffnen (simuliert), Position melden, Fenster schließen → Kern speichert und beendet sich selbst
		var pose := [31.5, 0.0, -14.25]
		var win := await fake_window(s, pose)
		c.call(win.ok, "Spielfenster beim Kern angemeldet (%s)" % ("Begrüßung mit Spielstand" if win.ok else win.get("error", "")))
		var gone := false
		for i in 100:
			await get_tree().create_timer(0.1).timeout
			if not OS.is_process_running(s.pid):
				gone = true
				break
		c.call(gone, "Fenster geschlossen → Kern beendet sich selbst")
		if not gone:
			await stop_core(s)
		var saved: Variant = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("saves/slot-1.json")))
		var pl: Variant = saved.get("player") if saved is Dictionary else null
		c.call(pl is Dictionary and pl.get("world", "") == "web" and Array(pl.get("position", [])) == pose, "Spielstand beim Schließen gespeichert, mit Spielerposition der Stadt (%s)" % str(pl))
		var klog := FileAccess.get_file_as_string(dir.path_join("logs/kern.log"))
		c.call("Client angemeldet: ui" in klog and "Spielfenster geschlossen" in klog, "Kernprotokoll: Fenster an-/abgemeldet, Ende wegen geschlossenem Fenster")
		c.call("Gespeichert (Beenden)" in klog and not s.token in klog, "Kernprotokoll: sauber gespeichert, Token nicht enthalten")
		# Zweiter Start: dieselbe Position kommt zurück (Weiterspielen an derselben Stelle)
		var s2 := await start_core(dir)
		c.call(s2 != null, "Kern erneut gestartet")
		if s2:
			var win2 := await fake_window(s2, pose)
			var wp: Variant = (win2.get("welcome", {}) as Dictionary).get("player")
			c.call(win2.ok and wp is Dictionary and Array(wp.get("position", [])) == pose and is_equal_approx(float(wp.get("pitch", 0)), -0.1), "Spielerposition nach Neustart wieder da")
			await stop_core(s2)
	for ok in results:
		if not ok:
			fails += 1
	print("SELFTEST OK" if fails == 0 else "SELFTEST FEHLER (%d)" % fails)
	return 0 if fails == 0 else 1


## ---------------------------------------------------------------- Installation (ohne Setup-EXE: aus dem entpackten ZIP)
func install() -> int:
	var target := arg_value("--target", OS.get_environment("LOCALAPPDATA").path_join("Programs").path_join("IT-Company-Simulator"))
	status("Installation nach %s …" % target)
	DirAccess.make_dir_recursive_absolute(target)
	var src := OS.get_executable_path().get_base_dir()
	for f in [EXE, PCK, BASE + "_console.exe", "update.json", "LIESMICH.txt"]:
		if FileAccess.file_exists(src.path_join(f)):
			DirAccess.copy_absolute(src.path_join(f), target.path_join(f))
	# ältere Programmdateien (IT-Company-Simulator.exe/.pck) entfernen – Verknüpfungen zeigen gleich auf die neue EXE
	if BASE != LEGACY_BASE:
		for f in [LEGACY_BASE + ".exe", LEGACY_BASE + ".pck", LEGACY_BASE + "_console.exe"]:
			if FileAccess.file_exists(target.path_join(f)):
				DirAccess.remove_absolute(target.path_join(f))
	rm_rf(target.path_join("app.neu"))
	_copy_dir(app_dir, target.path_join("app.neu"))
	rm_rf(target.path_join("app.alt"))
	if DirAccess.dir_exists_absolute(target.path_join("app")):
		DirAccess.rename_absolute(target.path_join("app"), target.path_join("app.alt"))
	DirAccess.rename_absolute(target.path_join("app.neu"), target.path_join("app"))
	rm_rf(target.path_join("app.alt"))
	if not has("--no-shortcuts"):
		var exe := target.path_join(EXE).replace("/", "\\")
		for lnk in [OS.get_environment("APPDATA").path_join("Microsoft/Windows/Start Menu/Programs/%s.lnk" % APP_NAME), OS.get_system_dir(OS.SYSTEM_DIR_DESKTOP).path_join("%s.lnk" % APP_NAME)]:
			var ps := "$w = New-Object -ComObject WScript.Shell; $l = $w.CreateShortcut('%s'); $l.TargetPath = '%s'; $l.WorkingDirectory = '%s'; $l.Description = '%s'; $l.Save()" % [str(lnk).replace("/", "\\"), exe, target.replace("/", "\\"), APP_NAME]
			OS.execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], [], false)
	var ok := FileAccess.file_exists(target.path_join("app/version.json")) and FileAccess.file_exists(target.path_join(EXE))
	out(("INSTALLIERT %s Version %s" % [target, current_version()]) if ok else "FEHLER Installation unvollständig")
	if ok and not has("--quiet") and not headless:
		OS.create_process(target.path_join(EXE), [], false)
	return 0 if ok else 1


func _copy_dir(from: String, to: String) -> void:
	DirAccess.make_dir_recursive_absolute(to)
	var d := DirAccess.open(from)
	if d == null:
		return
	for f in d.get_files():
		DirAccess.copy_absolute(from.path_join(f), to.path_join(f))
	for sub in d.get_directories():
		_copy_dir(from.path_join(sub), to.path_join(sub))
