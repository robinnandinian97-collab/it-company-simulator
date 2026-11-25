extends Node
## Verbindung zum Spielkern (WebSocket, JSON-Protokoll 1 – siehe ARCHITEKTUR_GODOT.md, Abschnitt 3).
##
## Hält einen Spiegel des Spielzustands (`state`), meldet Änderungen per Signal und ruft Kernfunktionen auf.
## Godot speichert selbst keine Spieldaten – die einzige Datenquelle ist der Kern.

signal connected
signal disconnected
## Teilbereiche des Zustands haben sich geändert (z. B. ["company", "inventory"])
signal state_changed(keys: Array)
## Spielereignis aus dem Kern (notify, sound, room:changed …)
signal core_event(event_name: String, data: Variant)
## Ganzer Spielstand ersetzt (Import, neues Spiel) – G5a: Welt setzt die Figur ggf. an den Start
signal state_replaced
signal _result_received(id: int, response: Dictionary)

const PROTOCOL := 1
const RETRY_SECONDS := 2.0

var state: Dictionary = {}
## Gespeicherte Spielerposition aus dem Kern (welcome/snapshot): {world, position, rotation, vehicleId} oder null
var player: Variant = null
var clock: Dictionary = {}
var rev := 0
var online := false
## Variante des Kerns: "dev" (Entwicklerfunktionen freigegeben) oder "release" (G5a: DEV-Konsole nur bei "dev")
var flavor := "release"
var status_text := "Nicht verbunden"

var _socket := WebSocketPeer.new()
var _url := ""
var _token := ""
var _hello_sent := false
var _next_id := 1
var _retry := 0.0
var _clock_running := false
## Windows-Release (Phase 11): vom Launcher gestartet – beim Schließen Kern (speichert) und Oberfläche beenden
var _release := false
var _ui_pid := -1
var _port := 47811


func _ready() -> void:
	_read_connection_info()
	_open()
	var args := OS.get_cmdline_user_args()
	if "--itcs-release" in args:
		_release = true
		for a in args:
			if a.begins_with("--itcs-ui-pid="):
				_ui_pid = int(a.get_slice("=", 1))
		get_tree().set_auto_accept_quit(false)
		get_window().title = "IT Company Simulator – Welt"


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST and _release:
		_release = false
		await shutdown_session()
		get_tree().quit()


## Kern sauber beenden (speichert Spielstand) und das Oberflächenfenster schließen
func shutdown_session() -> void:
	if _clock_running:
		set_clock_running(false)
	var r := HTTPRequest.new()
	r.timeout = 4.0
	add_child(r)
	if r.request("http://127.0.0.1:%d/shutdown" % _port, PackedStringArray(["Authorization: Bearer " + _token]), HTTPClient.METHOD_POST, "") == OK:
		await r.request_completed
	r.queue_free()
	if _ui_pid > 0 and OS.is_process_running(_ui_pid):
		OS.kill(_ui_pid)
	# Edge kann an weitere Prozesse übergeben – alle Prozesse mit dem Profil der Oberfläche beenden (nur dieses Profil)
	# (als -EncodedCommand: UTF-16LE/Base64, damit keine Anführungszeichen beim Prozessstart verloren gehen)
	var ps := "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedge.exe' -and $_.CommandLine -like '*ITCompanySimulator\\oberflaeche*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
	OS.execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Marshalls.raw_to_base64(ps.to_utf16_buffer())], [], false)


## Verbindungsdaten: Startparameter (--core-port=, --core-token=) haben Vorrang, sonst %APPDATA%\ITCompanySimulator\core.json
func _read_connection_info() -> void:
	var port := 47811
	var token := ""
	var path := OS.get_environment("APPDATA").path_join("ITCompanySimulator").path_join("core.json")
	if FileAccess.file_exists(path):
		var info: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
		if info is Dictionary:
			port = int(info.get("port", port))
			token = str(info.get("token", ""))
	for arg in OS.get_cmdline_user_args() + OS.get_cmdline_args():
		if arg.begins_with("--core-port="):
			port = int(arg.split("=")[1])
		elif arg.begins_with("--core-token="):
			token = arg.split("=")[1]
	_url = "ws://127.0.0.1:%d/ws" % port
	_token = token
	_port = port


func _open() -> void:
	_socket = WebSocketPeer.new()
	_hello_sent = false
	var err := _socket.connect_to_url(_url)
	status_text = "Verbinde mit %s …" % _url if err == OK else "Verbindungsfehler %d" % err


func _process(delta: float) -> void:
	_socket.poll()
	match _socket.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if not _hello_sent:
				_hello_sent = true
				_send({"type": "hello", "role": "godot", "protocol": PROTOCOL, "token": _token})
			while _socket.get_available_packet_count() > 0:
				_handle(_socket.get_packet().get_string_from_utf8())
		WebSocketPeer.STATE_CLOSED:
			if online:
				online = false
				disconnected.emit()
			status_text = "Spielkern nicht erreichbar (npm run core) – neuer Versuch …"
			_retry += delta
			if _retry >= RETRY_SECONDS:
				_retry = 0.0
				_read_connection_info()
				_open()


func _handle(text: String) -> void:
	var msg: Variant = JSON.parse_string(text)
	if not msg is Dictionary:
		return
	match str(msg.get("type", "")):
		"welcome":
			player = msg.get("player")
			state = msg.get("state", {})
			clock = msg.get("clock", {})
			rev = int(msg.get("rev", 0))
			flavor = str(msg.get("flavor", "release"))
			online = true
			status_text = "Verbunden mit dem Spielkern"
			connected.emit()
			state_changed.emit(state.keys())
			set_clock_running(_clock_running)
		"snapshot":
			# Vollständiger Zustand (Neuabgleich oder nach einem Spielstand-Import)
			player = msg.get("player", player)
			state = msg.get("state", {})
			clock = msg.get("clock", clock)
			rev = int(msg.get("rev", rev))
			flavor = str(msg.get("flavor", flavor))
			state_changed.emit(state.keys())
			state_replaced.emit()
		"patch":
			var changes: Dictionary = msg.get("changes", {})
			for key in changes.keys():
				state[key] = changes[key]
			clock = msg.get("clock", clock)
			rev = int(msg.get("rev", rev))
			state_changed.emit(changes.keys())
		"event":
			core_event.emit(str(msg.get("name", "")), msg.get("data"))
		"result":
			_result_received.emit(int(msg.get("id", -1)), msg)
		"error":
			status_text = "Kern meldet: %s" % str(msg.get("error", ""))
			push_warning(status_text)


func _send(msg: Dictionary) -> void:
	if _socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		_socket.send_text(JSON.stringify(msg))


## Kernfunktion aufrufen (nur freigegebene Namen, z. B. "company.addTransaction").
## Ergebnis: {"ok": bool, "value": Variant, "error": String}
func call_core(fn: String, args: Array = []) -> Dictionary:
	if not online:
		return {"ok": false, "value": null, "error": "Nicht mit dem Spielkern verbunden"}
	var id := _next_id
	_next_id += 1
	_send({"type": "call", "id": id, "fn": fn, "args": args})
	while true:
		var r: Array = await _result_received
		if r[0] == id:
			var res: Dictionary = r[1]
			return {"ok": res.get("ok", false), "value": res.get("value"), "error": str(res.get("error", ""))}
	return {}


## Spieluhr: läuft im Kern nur, solange Godot aktiv gespielt wird
func set_clock_running(running: bool) -> void:
	_clock_running = running
	_send({"type": "clock", "running": running})


## Spielerposition für Speichern und GPS (gedrosselt aufrufen)
func send_pose(position: Vector3, rotation_y: float, vehicle_id: String = "") -> void:
	_send({"type": "pose", "position": [position.x, position.y, position.z], "rotation": rotation_y, "vehicleId": vehicle_id if vehicle_id != "" else null})


## Hilfen für die Anzeige
static func format_money(value: float) -> String:
	var negative := value < 0.0
	var cents := int(round(absf(value) * 100.0))
	var euros := str(cents / 100)
	var grouped := ""
	var count := 0
	for i in range(euros.length() - 1, -1, -1):
		grouped = euros[i] + grouped
		count += 1
		if count % 3 == 0 and i > 0:
			grouped = "." + grouped
	return "%s%s,%02d €" % ["-" if negative else "", grouped, cents % 100]


static func format_clock(minute: int) -> String:
	return "%02d:%02d" % [minute / 60, minute % 60]
