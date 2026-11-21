class_name VisitDialog
extends PanelContainer
## Kundendialog an der Haustür (Phase 8). Zeigt, wer geöffnet hat, die Begrüßung, die Anliegen (Aufträge) mit
## Station, Zeitaufwand und fehlendem Werkzeug/Material und startet einen Auftrag. Die Daten liefert der Kern
## (field/fieldservice.doorbell), den Start übernimmt field/fieldservice.beginVisit – beides über world_main.

signal start_requested(ticket_id: String)
## Phase 9: Gerät entgegennehmen ("take"), zurückgeben ("return"), Abschlussbericht ("report", arg = Ursache)
signal job_action(kind: String, ticket_id: String, arg: String)
signal closed

var info: Dictionary = {}
var _body: VBoxContainer
var _status: Label
var _buttons: Array[Button] = []


func _init() -> void:
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	custom_minimum_size = Vector2(620, 0)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.07, 0.09, 0.13, 0.95)
	style.border_color = Color("3b8cff")
	style.border_width_top = 3
	style.set_content_margin_all(18)
	style.set_corner_radius_all(8)
	add_theme_stylebox_override("panel", style)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 10)
	add_child(_body)


func _label(text: String, size := 16, color := Color("e6edf5")) -> Label:
	var l := Label.new()
	l.text = text
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(580, 0)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	_body.add_child(l)
	return l


func _button(text: String, primary: bool, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(0, 38)
	if primary:
		b.add_theme_color_override("font_color", Color("ffffff"))
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color("2f7cf0")
		sb.set_corner_radius_all(5)
		sb.set_content_margin_all(8)
		b.add_theme_stylebox_override("normal", sb)
	b.pressed.connect(cb)
	return b


## Dialog mit den Daten aus doorbell() öffnen
func open(data: Dictionary) -> void:
	info = data
	for c in _body.get_children():
		c.queue_free()
	_buttons.clear()
	_label("%s · %s" % [data.get("contact", "Kunde"), data.get("role", "")], 22, Color("ffffff"))
	_label(str(data.get("company", "")), 14, Color("8a97a8"))
	_label("„%s“" % str(data.get("greeting", "")), 17, Color("cfe0ff"))
	var jobs: Array = data.get("jobs", [])
	for j in jobs:
		var box := VBoxContainer.new()
		_body.add_child(box)
		var head := Label.new()
		head.text = "%s · %s" % [j.number, j.title]
		head.add_theme_font_size_override("font_size", 17)
		head.add_theme_color_override("font_color", Color("ffd27a"))
		box.add_child(head)
		var lines := PackedStringArray()
		lines.append("Anliegen: „%s“" % str(j.problem))
		lines.append("Wo: %s · geschätzt %d Min. vor Ort" % [j.station, int(j.minutes)])
		var miss: Array = Array(j.get("missingTools", [])) + Array(j.get("missingParts", []))
		if not miss.is_empty():
			lines.append("Fehlt im Fahrzeug: %s" % ", ".join(PackedStringArray(miss)))
		var txt := Label.new()
		txt.text = "\n".join(lines)
		txt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		txt.custom_minimum_size = Vector2(580, 0)
		txt.add_theme_color_override("font_color", Color("ff9b8f") if not miss.is_empty() else Color("d9e2ee"))
		box.add_child(txt)
		var label := "Auftrag %s läuft bereits" % j.number if j.started else ("Erledigt – Bericht bestätigen lassen" if j.solved else "Auftrag %s besprechen und starten" % j.number)
		var b := _button(label, not j.started and not j.solved, func() -> void: start(str(j.ticketId)))
		b.disabled = bool(j.started) or bool(j.solved)
		b.set_meta("ticket", str(j.ticketId))
		if not (bool(j.started) or bool(j.solved)):
			box.add_child(b)
		_buttons.append(b)
		_job_controls(box, j)
	if jobs.is_empty():
		_label("Hier gibt es heute nichts zu tun.", 15, Color("8a97a8"))
	elif not bool(data.get("arrived", false)):
		_label("Ohne Firmenwagen beim Kunden hast du weder Werkzeug noch Material dabei – fahr erst vor.", 15, Color("ffb020"))
	_status = _label("", 15, Color("8ff0ab"))
	_status.visible = false
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_END
	_body.add_child(row)
	row.add_child(_button("Verabschieden (Esc)", false, close))
	visible = true


## Phase 9: Gerät übergeben/zurückgeben und Abschlussbericht je nach Stand des Auftrags
func _job_controls(box: VBoxContainer, j: Dictionary) -> void:
	var tid := str(j.ticketId)
	var dev: Variant = j.get("device")
	var started := bool(j.get("started", false))
	var solved := bool(j.get("solved", false))
	if dev is Dictionary:
		var at := str(dev.at)
		if started and not solved and at == "kunde":
			box.add_child(_button("%s entgegennehmen (zur Reparatur in die mobile Werkstatt)" % dev.label, true, func() -> void: job_action.emit("take", tid, "")))
		elif not solved and at in ["spieler", "fahrzeug"]:
			_note(box, "Das Gerät (%s) ist bei dir – repariere es an der Arbeitsbank im Transporter." % dev.label)
		elif solved and at == "spieler":
			box.add_child(_button("Repariertes Gerät zurückgeben", true, func() -> void: job_action.emit("return", tid, "")))
		elif solved and at == "fahrzeug":
			_note(box, "Das reparierte Gerät liegt noch auf der Arbeitsbank im Transporter.")
	var ready_for_report: bool = solved and (not dev is Dictionary or str(dev.at) == "zurueck")
	if ready_for_report:
		var pick := OptionButton.new()
		pick.add_item("– Ursache dokumentieren –", 0)
		pick.set_item_metadata(0, "")
		var i := 1
		for c in j.get("causes", []):
			pick.add_item(str(c.label), i)
			pick.set_item_metadata(i, str(c.id))
			i += 1
		pick.name = "Ursache_" + tid
		box.add_child(pick)
		box.add_child(_button("Bericht vom Kunden bestätigen lassen und abrechnen", true, func() -> void: job_action.emit("report", tid, str(pick.get_item_metadata(pick.selected)))))


func _note(box: VBoxContainer, text: String) -> void:
	var l := Label.new()
	l.text = text
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(580, 0)
	l.add_theme_color_override("font_color", Color("ffd27a"))
	box.add_child(l)


## Ursache für den Bericht wählen (Test)
func choose_cause(ticket_id: String, cause_id: String) -> bool:
	var pick := find_child("Ursache_" + ticket_id, true, false) as OptionButton
	if pick == null:
		return false
	for i in pick.item_count:
		if str(pick.get_item_metadata(i)) == cause_id:
			pick.select(i)
			return true
	return false


## Auftrag starten (Knopf oder Test)
func start(ticket_id: String) -> void:
	for b in _buttons:
		if b.get_meta("ticket") == ticket_id:
			b.disabled = true
	start_requested.emit(ticket_id)


## Ergebnis des Kerns anzeigen
func show_result(ok: bool, text: String, ticket_id: String) -> void:
	if _status == null:
		return
	_status.text = text
	_status.add_theme_color_override("font_color", Color("8ff0ab") if ok else Color("ff9b8f"))
	_status.visible = true
	for b in _buttons:
		if b.get_meta("ticket") == ticket_id:
			b.disabled = ok
			if ok:
				b.text = "Auftrag läuft"


func close() -> void:
	if not visible:
		return
	visible = false
	closed.emit()


func _unhandled_input(event: InputEvent) -> void:
	if visible and event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()
