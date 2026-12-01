class_name HomeBreakIn
extends Node3D
## Einbruch in Wohnungen (G9d) – Port von buildHomeBreakIn (src/world/rooms/homeBreakIn.ts); Regeln im Kern
## (src/systems/residential/burglary, noise, loot):
##  - nachts (mit Keller, ohne Fahndungssperre): an Haustür, Terrassen-/Hoftür und gekippten Erdgeschossfenstern
##    „Einbruch planen“ – Bewohner, Beobachtung, Ausrüstung, Notizbuch, Zugänge mit Chance und Lärm (core.homePlan),
##  - Schloss-Minispiel: Stifte nacheinander setzen (Leertaste/Linksklick im grünen Bereich), Fehlversuche sind laut,
##  - im Haus: Wände mit Türöffnungen, Geschossdecken, Treppe, Möbel als Kollision; E durchsucht Möbel (mit Fortschritt)
##    bzw. packt Geräte ein; C duckt (leiser, langsamer, schwerer zu sehen); Rennen ist laut, Umstoßen sehr laut,
##  - jede Handlung macht Lärm – Bewohner hören ihn gedämpft durch Wände und Decken, wachen auf, machen Licht und sehen
##    nach; wer dich sieht, ruft die Polizei (homeDetected); durch eine Tür oder das Fenster hinaus endet der Einbruch.

const DEVICE := ["laptop", "pc", "tv", "konsole"]

var world: Node                    ## world_main (core_call, player, hud_toast)
var res: Residential
var residents: Residents
var player: Player
var rules := {}
var plan_points: Array[InteractPoint] = []
var run_points: Array[InteractPoint] = []
var body: StaticBody3D
var active: Dictionary = {}        ## Haus des laufenden Einbruchs
var run_unit := ""
var alert := 0.5
var crouch := false
var noise_now := 0.0
var noise_max := 0.0
var aware := {}                    ## Person → {name, level, state, see, timer, target}
var searching: Dictionary = {}
var minigame: Dictionary = {}
var was_inside := false
var _walked := 0.0
var _last := Vector3.ZERO
var _bump := 0.0
var _last_arrests := -1
var _detected_sent := false

var panel: InfoPanel
var hud: PanelContainer
var _hud_title: Label
var _hud_state: Label
var _noise_bar: ColorRect
var _progress: ProgressBar
var lock_ui: PanelContainer
var _lock_pins: HBoxContainer
var _lock_mark: ColorRect
var _lock_zone: ColorRect
var _lock_title: Label
var _lock_time: Label


func setup(w: Node, residential: Residential, people: Residents, ui: CanvasLayer) -> void:
	name = "Einbruch"
	world = w
	res = residential
	residents = people
	player = w.player
	body = StaticBody3D.new()
	body.name = "Hauskollision"
	add_child(body)
	_build_ui(ui)
	_build_plan_points()
	var r: Dictionary = await _core("core.homeRules", [])
	if r.get("ok", false):
		rules = r.value


func _core(fn: String, args: Array) -> Dictionary:
	return await world.core_call(fn, args)


# ------------------------------------------------------------------ Lokal ↔ Welt
static func lx(h: Dictionary, u: float, v: float) -> Vector2:
	var f: Dictionary = h.frame
	return Vector2(float(f.cx) + float(f.ax) * u + float(f.ix) * v, float(f.cz) + float(f.az) * u + float(f.iz) * v)


static func local_of(h: Dictionary, x: float, z: float) -> Vector2:
	var f: Dictionary = h.frame
	var dx := x - float(f.cx)
	var dz := z - float(f.cz)
	return Vector2(dx * float(f.ax) + dz * float(f.az), dx * float(f.ix) + dz * float(f.iz))


static func in_box(b: Dictionary, u: float, v: float, pad := 0.0) -> bool:
	return u >= float(b.u0) - pad and u <= float(b.u1) + pad and v >= float(b.v0) - pad and v <= float(b.v1) + pad


func floor_of(h: Dictionary, y: float) -> int:
	var f := 0
	for k in int(h.floors):
		if Residents.floor_y(h, k) <= y + 0.6:
			f = k
	return f


# ------------------------------------------------------------------ Geräusche (wie noise.ts)
func emitted(kind: String) -> float:
	var n: Dictionary = (rules.get("noise", {}) as Dictionary).get(kind, {"level": 0.2, "radius": 8})
	var l := float(n.level)
	if (kind == "schritt" or kind == "rennen") and _worn("leise-schuhe"):
		l *= 0.45
	if crouch and kind in ["schritt", "aufheben", "schublade", "schrank"]:
		l *= 0.65
	return l


static func perceived(level: float, radius: float, dist: float, walls: int, floors: int) -> float:
	if dist >= radius:
		return 0.0
	return maxf(0.0, level * (1.0 - dist / radius) * pow(0.55, walls) * pow(0.4, floors))


static func wake_threshold(a: float, asleep: bool) -> float:
	return (0.95 if asleep else 0.45) * (1.25 - a * 0.6)


static func sight_range(lamp: bool, crouched: bool, lit: bool) -> float:
	var r := 7.0 if lit else 3.2
	if lamp:
		r = maxf(r, 8.0)
	if crouched:
		r *= 0.6
	return r


func _worn(def: String) -> bool:
	var inv: Dictionary = CoreClient.state.get("playerInv", {})
	for e in inv.get("items", []):
		if str(e.get("def", "")) == def and e.get("worn", false):
			return true
	return false


func emit(kind: String) -> void:
	var level := emitted(kind)
	noise_now = maxf(noise_now, level)
	noise_max = maxf(noise_max, level)
	if active.is_empty():
		return
	var h := active
	var p := player.global_position
	var lp := local_of(h, p.x, p.z)
	var src_floor := floor_of(h, p.y)
	var src_room := _room_at(h, src_floor, lp)
	var radius := float(((rules.get("noise", {}) as Dictionary).get(kind, {"radius": 8}) as Dictionary).radius)
	for id in aware:
		var a: Dictionary = aware[id]
		var w := residents.where(id)
		if w.is_empty():
			continue
		var dist := Vector2(float(w.u) - lp.x, float(w.v) - lp.y).length() + absf(int(w.floor) - src_floor) * 2.5
		var same: bool = not src_room.is_empty() and w.room == src_room.id
		var walls := 0 if same else (1 if int(w.floor) == src_floor else 0)
		var heard := perceived(level, radius, dist, walls, absi(int(w.floor) - src_floor))
		if heard <= 0.0:
			continue
		a.level = float(a.level) + heard
		if not src_room.is_empty():
			a.target = {"room": src_room, "u": lp.x, "v": lp.y}


func _room_at(h: Dictionary, f: int, lp: Vector2) -> Dictionary:
	for r in h.rooms:
		if int(r.floor) == f and in_box(r.box, lp.x, lp.y, 0.05):
			return r
	return {}


# ------------------------------------------------------------------ Planung (Zugänge in der Welt)
func _build_plan_points() -> void:
	for h in res.houses:
		for spec in [["vorn", float(h.doorU), float(h.body.v0) - 0.2], ["hinten", float(h.backDoorU), float(h.body.v1) + 0.2]]:
			var p := lx(h, spec[1], spec[2])
			var ip := InteractPoint.new()
			ip.position = Vector3(p.x, float(h.plinth) + 1.15, p.y)
			ip.reach = 2.4
			var where: String = spec[0]
			var hh: Dictionary = h
			ip.prompt_cb = func() -> String: return ("Einbruch planen – %s %s" % [hh.street, int(hh.number)]) if where == "vorn" else ("Hoftür untersuchen" if hh.type == "mfh" else "Terrassentür untersuchen")
			ip.act_cb = func() -> void: open_plan(str(hh.id), where, "")
			ip.add_to_group("interactable")
			ip.visible = false
			add_child(ip)
			plan_points.append(ip)
			ip.set_meta("kind", "door")
		for w in h.windows:
			if int(w.floor) != 0 or w.get("unit") == null or str(w.room) == "bad":
				continue
			var ip2 := InteractPoint.new()
			ip2.position = Vector3(float(w.x) + float(w.nx) * 0.15, float(w.y), float(w.z) + float(w.nz) * 0.15)
			ip2.reach = 2.2
			var unit := str(w.unit)
			var hid := str(h.id)
			ip2.prompt_cb = func() -> String: return "Gekipptes Fenster untersuchen"
			ip2.act_cb = func() -> void: open_plan(hid, "fenster", unit)
			ip2.add_to_group("interactable")
			ip2.visible = false
			ip2.set_meta("kind", "window")
			ip2.set_meta("unit", unit)
			add_child(ip2)
			plan_points.append(ip2)


## Sichtbarkeit der Zugänge (nachts planbar) und der Klingelschilder (sonst) – aus core.residentialLights
func set_gate(can_plan: bool, tilted: Array) -> void:
	for ip in plan_points:
		ip.visible = can_plan and (ip.get_meta("kind") == "door" or tilted.has(ip.get_meta("unit")))
	for id in res.plates:
		(res.plates[id] as Node3D).visible = not can_plan


func open_plan(house_id: String, where: String, unit_id: String) -> void:
	var r: Dictionary = await _core("core.homePlan", [house_id, where, unit_id])
	if not r.get("ok", false):
		world.hud_toast(str(r.get("error", "Planung nicht möglich")), "warning", "Einbruch")
		return
	var v: Dictionary = r.value
	var u: Dictionary = v.unit
	var g: Dictionary = v.gear
	var rows: Array = []
	for o in v.options:
		var val: String = str(o.reason) if o.reason != null else ("Hinweis vom Datenträger – leise, ohne Werkzeug" if o.id == "schluessel" else "Chance ≈ %d %% · Lärm %s · %s" % [roundi(float(o.chance) * 100.0), "hoch" if float(o.noise) >= 0.45 else ("mittel" if float(o.noise) >= 0.3 else "gering"), o.toolName])
		rows.append({"label": "%s · %s" % [o.label, o.where], "value": val, "status": ("ok" if o.here else "muted") if o.available else "warn"})
	var sections: Array = []
	if v.blocked != null:
		sections.append({"heading": "Nicht möglich", "text": str(v.blocked)})
	sections.append({"heading": "Bewohner", "rows": [{"label": u.label, "value": "%s · %d Person(en)%s" % [u.name, int(u.persons), ", mit Kindern" if u.family else ""], "status": "muted"}]})
	sections.append({"heading": "Beobachtung", "text": str(v.observation)})
	if not (v.notes as Array).is_empty():
		sections.append({"heading": "Notizbuch", "list": v.notes})
	sections.append({"heading": "Ausrüstung", "rows": [
		{"label": "Handschuhe", "value": "angezogen – keine Fingerabdrücke" if g.gloves else "nicht angezogen – du hinterlässt Spuren", "status": "ok" if g.gloves else "warn"},
		{"label": "Leise Sneaker", "value": "angezogen – leise Schritte" if g.quietShoes else "nicht angezogen", "status": "ok" if g.quietShoes else "muted"},
		{"label": "Lampe", "value": "dabei (fällt auf, wenn jemand wach ist)" if g.lamp else "keine – drinnen ist es dunkel", "status": "muted"},
		{"label": "Platz in Tasche/Taschen", "value": "%s kg frei" % str(g.freeKg).replace(".", ","), "status": "warn" if float(g.freeKg) < 3.0 else "ok"}]})
	sections.append({"heading": "Zugänge", "rows": rows})
	var actions: Array = []
	if (v.units as Array).size() > 1 and unit_id == "":
		for un in v.units:
			if un.id != u.id:
				var uid := str(un.id)
				actions.append({"label": "%s (%s)" % [un.label, un.name], "run": func() -> void: open_plan(house_id, where, uid)})
	actions.append({"label": "Beobachtung notieren", "run": func() -> void:
		await _core("residential/burglary.homeNote", [u.id, "%s: %s" % [u.label, v.observation]])
		open_plan(house_id, where, unit_id)})
	if v.blocked == null:
		for o in v.options:
			if o.here and o.available:
				var opt: Dictionary = o
				actions.append({"label": "Fenster aufhebeln" if o.id == "fenster" else ("Mit Ersatzschlüssel öffnen" if o.id == "schluessel" else "Schloss knacken"), "primary": true, "run": func() -> void: _choose(house_id, str(u.id), opt, float(u.alert))})
	panel.open(str(v.title), "Einbruch planen · %s" % u.label, sections, actions)


func _choose(house_id: String, unit_id: String, o: Dictionary, unit_alert: float) -> void:
	alert = unit_alert
	if o.id == "schluessel":
		_try(house_id, unit_id, "schluessel", 1.0)
	else:
		start_pick(house_id, unit_id, o)


# ------------------------------------------------------------------ Schloss-Minispiel
func start_pick(house_id: String, unit_id: String, o: Dictionary) -> void:
	var pins := int(o.get("pins", 4))
	minigame = {"house": house_id, "unit": unit_id, "entry": str(o.id), "pins": pins, "set": 0, "misses": 0, "t": 0.0, "limit": 14.0 + pins * 2.0, "pos": 0.0, "dir": 1.0, "speed": 0.75 + pins * 0.07, "zone": 0.3 + randf() * 0.5, "width": 0.2, "at": player.global_position}
	player.frozen = true
	_lock_title.text = "Fensterflügel aufhebeln" if o.id == "fenster" else "Schloss knacken"
	lock_ui.visible = true
	_render_pins()


func _render_pins() -> void:
	for c in _lock_pins.get_children():
		c.queue_free()
	for i in int(minigame.pins):
		var r := ColorRect.new()
		r.custom_minimum_size = Vector2(22, 34)
		r.color = UiStyle.OK if i < int(minigame.set) else (UiStyle.ACCENT if i == int(minigame.set) else UiStyle.DIM)
		_lock_pins.add_child(r)
	_lock_zone.anchor_left = float(minigame.zone) - float(minigame.width) / 2.0
	_lock_zone.anchor_right = float(minigame.zone) + float(minigame.width) / 2.0


func pick_press() -> void:
	if minigame.is_empty():
		return
	var m := minigame
	if absf(float(m.pos) - float(m.zone)) <= float(m.width) / 2.0:
		m.set = int(m.set) + 1
		Sfx.play("click", 0.5)
		if int(m.set) >= int(m.pins):
			end_pick(true)
			return
		m.zone = 0.15 + randf() * 0.7
		m.width = maxf(0.1, float(m.width) - 0.015)
		m.speed = float(m.speed) + 0.08
	else:
		m.misses = int(m.misses) + 1
		m.set = maxi(0, int(m.set) - 1)
		emit("fenster" if m.entry == "fenster" else "schloss")
		Sfx.play("drawer", 0.25)
	_render_pins()


func end_pick(done: bool, forced := -1.0) -> void:
	if minigame.is_empty():
		return
	var m := minigame
	minigame = {}
	lock_ui.visible = false
	player.frozen = false
	if not done and forced < 0.0:
		world.hud_toast("Abgebrochen.", "info", "Einbruch")
		return
	var q := forced if forced >= 0.0 else maxf(0.0, float(m.set) / float(m.pins) * (1.0 - minf(0.5, int(m.misses) * 0.08)))
	_try(str(m.house), str(m.unit), str(m.entry), q)


func _try(house_id: String, unit_id: String, entry: String, quality: float) -> void:
	var r: Dictionary = await _core("residential/burglary.homeBreakIn", [unit_id, entry, quality])
	var v: Dictionary = r.get("value", {}) if r.get("value") is Dictionary else {}
	if not r.get("ok", false):
		world.hud_toast(str(r.get("error", "")), "warning", "Einbruch")
		return
	if v.get("noise") != null and not v.get("ok", false):
		emit(str(v.noise))
	world.hud_toast(str(v.get("text", "")), "success" if v.get("ok", false) else "warning", "Einbruch")
	if v.get("ok", false):
		begin_run(house_id, unit_id, entry)


# ------------------------------------------------------------------ Im Haus
func begin_run(house_id: String, unit_id: String, entry: String) -> void:
	var h: Dictionary = res.house_by_id.get(house_id, {})
	if h.is_empty():
		return
	active = h
	run_unit = unit_id
	res.load_interior(house_id)
	res.set_house_solid(house_id, false)
	_build_colliders(h)
	residents.focus = unit_id
	aware.clear()
	for id in residents.people:
		var p: Dictionary = residents.people[id]
		if str(p.unit) == unit_id and p.spot != null:
			aware[id] = {"name": str(p.name), "level": 0.0, "state": "schlaeft" if str(p.get("activity", "")) == "schlaeft" else "wach", "see": 0.0, "timer": 0.0, "target": null}
	_setup_run_points(h, unit_id)
	noise_max = 0.0
	_walked = 0.0
	was_inside = entry == "fenster"
	_last = player.global_position
	_detected_sent = false
	if entry == "fenster":
		var best: Dictionary = {}
		var bd := INF
		for w in h.windows:
			if w.get("unit") == unit_id and int(w.floor) == 0:
				var d := Vector2(float(w.x) - player.global_position.x, float(w.z) - player.global_position.z).length()
				if d < bd:
					bd = d
					best = w
		if not best.is_empty():
			player.place(float(best.x) - float(best.nx) * 0.9, float(best.z) - float(best.nz) * 0.9, atan2(float(best.nx), float(best.nz)), Residents.floor_y(h, 0))
			var out := InteractPoint.new()
			out.position = Vector3(float(best.x) - float(best.nx) * 0.2, float(best.y), float(best.z) - float(best.nz) * 0.2)
			out.reach = 2.0
			var bw := best
			out.prompt_cb = func() -> String: return "Durch das Fenster hinaus"
			out.act_cb = func() -> void:
				emit("fenster")
				player.place(float(bw.x) + float(bw.nx) * 1.2, float(bw.z) + float(bw.nz) * 1.2, atan2(-float(bw.nx), -float(bw.nz)))
				leave()
			out.add_to_group("interactable")
			add_child(out)
			run_points.append(out)
	hud.visible = true


## Begehbares Haus: Wände mit Türöffnungen je Geschoss, Decken mit Treppenloch, Treppe, Möbel, Stufen an den Türen
func _build_colliders(h: Dictionary) -> void:
	for c in body.get_children():
		c.queue_free()
	var B: Dictionary = h.body
	var T := 0.3
	var fh := float(h.floorH)
	var mfh: bool = h.type == "mfh"
	var rect := func(u0: float, u1: float, v0: float, v1: float, y0: float, y1: float) -> void:
		var a := lx(h, u0, v0)
		var b := lx(h, u1, v1)
		if absf(b.x - a.x) < 0.01 or absf(b.y - a.y) < 0.01 or y1 - y0 < 0.01:
			return
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(absf(b.x - a.x), y1 - y0, absf(b.y - a.y))
		cs.shape = bs
		cs.position = Vector3((a.x + b.x) / 2.0, (y0 + y1) / 2.0, (a.y + b.y) / 2.0)
		body.add_child(cs)
	var gap_wall := func(along_u: bool, at0: float, at1: float, a: float, b: float, gaps: Array, y0: float, y1: float) -> void:
		var cur := a
		gaps.sort_custom(func(p: Array, q: Array) -> bool: return p[0] < q[0])
		for g in gaps:
			if float(g[0]) > cur:
				if along_u:
					rect.call(cur, float(g[0]), at0, at1, y0, y1)
				else:
					rect.call(at0, at1, cur, float(g[0]), y0, y1)
			cur = maxf(cur, float(g[1]))
		if b > cur:
			if along_u:
				rect.call(cur, b, at0, at1, y0, y1)
			else:
				rect.call(at0, at1, cur, b, y0, y1)
	# Boden des Erdgeschosses (Sockel) und Stufen vor den Türen
	var y00 := Residents.floor_y(h, 0)
	rect.call(float(B.u0), float(B.u1), float(B.v0), float(B.v1), 0.0, y00)
	_ramp(h, float(h.doorU), float(B.v0) - 1.15, float(B.v0), 0.0, y00, 1.4)
	_ramp(h, float(h.backDoorU), float(B.v1) + 1.15, float(B.v1), 0.0, y00, 1.6)
	for f in int(h.floors):
		var y0 := Residents.floor_y(h, f)
		var y1 := y0 + fh
		# Außenwände (Erdgeschoss: Haus- und Terrassentür offen)
		var front: Array = [[float(h.doorU) - 0.6, float(h.doorU) + 0.6]] if f == 0 else []
		var back: Array = [[float(h.backDoorU) - 0.65, float(h.backDoorU) + 0.65]] if f == 0 else []
		gap_wall.call(true, float(B.v0), float(B.v0) + T, float(B.u0), float(B.u1), front, y0, y1)
		gap_wall.call(true, float(B.v1) - T, float(B.v1), float(B.u0), float(B.u1), back, y0, y1)
		rect.call(float(B.u0), float(B.u0) + T, float(B.v0), float(B.v1), y0, y1)
		rect.call(float(B.u1) - T, float(B.u1), float(B.v0), float(B.v1), y0, y1)
		# Decke/Boden darüber mit Treppenloch
		if f > 0:
			var hole: Dictionary = {}
			for s in h.stairs:
				if int(s.floor) + 1 == f:
					hole = s.box
			if hole.is_empty():
				rect.call(float(B.u0), float(B.u1), float(B.v0), float(B.v1), y0 - 0.12, y0)
			else:
				rect.call(float(B.u0), float(B.u1), float(B.v0), float(hole.v0), y0 - 0.12, y0)
				rect.call(float(B.u0), float(B.u1), float(hole.v1), float(B.v1), y0 - 0.12, y0)
				rect.call(float(B.u0), float(hole.u0), float(hole.v0), float(hole.v1), y0 - 0.12, y0)
				rect.call(float(hole.u1), float(B.u1), float(hole.v0), float(hole.v1), y0 - 0.12, y0)
		# Innenwände mit Türöffnungen (Mehrfamilienhaus: nur die Wohnungstür der Einbruchswohnung offen)
		var rooms: Array = h.rooms.filter(func(r: Dictionary) -> bool: return int(r.floor) == f)
		var by_id := {}
		for r in rooms:
			by_id[r.id] = r
		var doors: Array = []
		for d in h.innerDoors:
			if int(d.floor) != f:
				continue
			if mfh:
				var ra: Dictionary = by_id.get(d.a, {})
				var rb: Dictionary = by_id.get(d.b, {})
				if ra.get("kind") == "treppe" or rb.get("kind") == "treppe":
					var u: Variant = ra.get("unit") if ra.get("unit") != null else rb.get("unit")
					if str(u) != run_unit:
						continue
			doors.append(d)
		var seen := {}
		for r in rooms:
			var bx: Dictionary = r.box
			for e in [["u", float(bx.v0), float(bx.u0), float(bx.u1)], ["u", float(bx.v1), float(bx.u0), float(bx.u1)], ["v", float(bx.u0), float(bx.v0), float(bx.v1)], ["v", float(bx.u1), float(bx.v0), float(bx.v1)]]:
				var outer: bool = (absf(e[1] - float(B.v0)) < 0.03 or absf(e[1] - float(B.v1)) < 0.03) if e[0] == "u" else (absf(e[1] - float(B.u0)) < 0.03 or absf(e[1] - float(B.u1)) < 0.03)
				if outer:
					continue
				var key := "%s:%.2f:%.2f:%.2f" % e
				if seen.has(key):
					continue
				seen[key] = true
				var gaps: Array = []
				for d in doors:
					if d.along == e[0] and absf(float(d.at) - e[1]) < 0.03 and float(d.c) > e[2] and float(d.c) < e[3]:
						gaps.append([float(d.c) - float(d.w) / 2.0, float(d.c) + float(d.w) / 2.0])
				gap_wall.call(e[0] == "u", e[1] - 0.07, e[1] + 0.07, e[2], e[3], gaps, y0, y1)
		# Treppe als Rampe (steigt in +v) mit Geländer
		for s in h.stairs:
			if int(s.floor) != f:
				continue
			var sb: Dictionary = s.box
			var cu := (float(sb.u0) + float(sb.u1)) / 2.0
			_ramp(h, cu, float(sb.v0), float(sb.v1), y0, y0 + fh, float(sb.u1) - float(sb.u0))
			rect.call(float(sb.u0) - 0.05, float(sb.u0), float(sb.v0) + 0.3, float(sb.v1), y0, y0 + fh + 1.0)
			rect.call(float(sb.u1), float(sb.u1) + 0.05, float(sb.v0) + 0.3, float(sb.v1), y0, y0 + fh + 1.0)
	# Möbel (ohne flache Teile und mitgenommene Geräte)
	var items: Array = ((res.geo.interiors as Dictionary).get(h.id, {}) as Dictionary).get("items", [])
	var room_y := {}
	for r in h.rooms:
		room_y[r.id] = float(r.y0)
	for it in items:
		if it.flat or res.taken.has(it.id):
			continue
		var y0b: float = float(room_y.get(it.room, 0.0)) + float(it.y)
		rect.call(float(it.u0), float(it.u1), float(it.v0), float(it.v1), y0b, y0b + maxf(0.5, float(it.h)))


## Rampe in Haus-Koordinaten: Mitte u, von v0 (Höhe y0) nach v1 (Höhe y1)
func _ramp(h: Dictionary, u: float, v0: float, v1: float, y0: float, y1: float, width: float) -> void:
	var a := lx(h, u, v0)
	var b := lx(h, u, v1)
	var p0 := Vector3(a.x, y0, a.y)
	var p1 := Vector3(b.x, y1, b.y)
	var fwd := (p1 - p0).normalized()
	var right := Vector3(float(h.frame.ax), 0, float(h.frame.az)).normalized()
	var up := fwd.cross(right).normalized()
	if up.y < 0.0:
		up = -up
		right = -right
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(width, 0.1, (p1 - p0).length())
	cs.shape = bs
	cs.transform = Transform3D(Basis(right, up, fwd).orthonormalized(), (p0 + p1) / 2.0 - up * 0.05)
	body.add_child(cs)


func _setup_run_points(h: Dictionary, unit_id: String) -> void:
	for ip in run_points:
		ip.queue_free()
	run_points.clear()
	var items: Array = ((res.geo.interiors as Dictionary).get(h.id, {}) as Dictionary).get("items", [])
	var room_y := {}
	for r in h.rooms:
		room_y[r.id] = float(r.y0)
	for it in items:
		if it.unit != unit_id or it.search == null:
			continue
		var c := lx(h, (float(it.u0) + float(it.u1)) / 2.0, (float(it.v0) + float(it.v1)) / 2.0)
		var ip := InteractPoint.new()
		ip.position = Vector3(c.x, float(room_y.get(it.room, 0.0)) + float(it.y) + maxf(0.25, float(it.h)) / 2.0, c.y)
		ip.reach = 2.3
		var item: Dictionary = it
		var device: bool = DEVICE.has(str(it.search))
		ip.prompt_cb = func() -> String:
			if device:
				return "%s – einpacken" % item.label
			return "%s – %s" % [item.label, "schon durchsucht" if _emptied(str(item.id)) else "durchsuchen"]
		ip.act_cb = func() -> void: start_search(item, device)
		ip.add_to_group("interactable")
		add_child(ip)
		run_points.append(ip)


func _emptied(item_id: String) -> bool:
	var homes: Dictionary = CoreClient.state.get("homes", {})
	var d: Variant = (homes.get("emptied", {}) as Dictionary).get(item_id)
	var day := int((CoreClient.state.get("time", {}) as Dictionary).get("day", 1))
	return d != null and day - int(d) < 14


func start_search(item: Dictionary, device: bool) -> void:
	if not searching.is_empty() or (not device and _emptied(str(item.id))) or (device and res.taken.has(item.id)):
		return
	var s := str(item.search)
	var total := (4.0 if s == "tv" else (3.0 if s == "pc" else 1.8)) if device else (5.0 if s == "kleiderschrank" else (4.0 if s == "schreibtisch" else (2.5 if s == "nachttisch" else 3.2)))
	searching = {"item": item, "t": 0.0, "total": total, "device": device, "noise_t": 0.4, "at": player.global_position}


func _finish_search(sr: Dictionary) -> void:
	var item: Dictionary = sr.item
	var fn := "residential/burglary.homeTakeDevice" if sr.device else "residential/burglary.homeSearch"
	var r: Dictionary = await _core(fn, [item.id])
	var v: Dictionary = r.get("value", {}) if r.get("value") is Dictionary else {}
	if v.get("noise") != null:
		emit(str(v.noise))
	world.hud_toast(str(v.get("text", r.get("error", ""))), ("success" if not (v.get("found", []) as Array).is_empty() else "info") if v.get("ok", false) else "warning", str(item.label))
	if v.get("ok", false) and sr.device:
		res.taken[item.id] = true
		res.unload_interior(str(active.id))
		res.load_interior(str(active.id))
		_build_colliders(active)


func leave() -> void:
	if active.is_empty():
		return
	await _core("residential/burglary.homeLeave", [])
	exit_house()


func exit_house() -> void:
	if active.is_empty():
		return
	for c in body.get_children():
		c.queue_free()
	res.set_house_solid(str(active.id), true)
	for ip in run_points:
		ip.queue_free()
	run_points.clear()
	residents.focus = ""
	residents.overrides.clear()
	res.light_override.clear()
	res.refresh_lights()
	aware.clear()
	searching = {}
	set_crouch(false)
	active = {}
	run_unit = ""
	hud.visible = false


func set_crouch(on: bool) -> void:
	crouch = on
	player.speed_factor = 0.5 if on else 1.0
	player.eye_offset = -0.65 if on else 0.0


# ------------------------------------------------------------------ Bewohner reagieren
func _update_aware(dt: float, h: Dictionary) -> void:
	var run: Variant = (CoreClient.state.get("homes", {}) as Dictionary).get("run")
	var lamp: bool = (CoreClient.state.get("playerInv", {}) as Dictionary).get("lightOn", false)
	var p := player.global_position
	var pf := floor_of(h, p.y)
	var lp := local_of(h, p.x, p.z)
	var proom := _room_at(h, pf, lp)
	var u: Dictionary = res.units.get(run_unit, {})
	var room_lit: bool = not proom.is_empty() and proom.get("unit") == run_unit and (u.get("lit", []) as Array).has(proom.kind)
	var detected: bool = run is Dictionary and run.get("detected", false)
	for id in aware:
		var a: Dictionary = aware[id]
		a.level = maxf(0.0, float(a.level) - float(rules.get("awareDecay", 0.06)) * dt)
		var w := residents.where(id)
		if a.state == "schlaeft" and float(a.level) > wake_threshold(alert, true):
			a.state = "aufgewacht"
			a.timer = 3.0 + randf() * 3.0
			if not w.is_empty():
				res.set_room_light(run_unit, _kind_of(h, str(w.room)), true)
			world.hud_toast("Im Haus geht ein Licht an – %s ist aufgewacht." % str(a.name).get_slice(" ", 0), "warning", "Einbruch")
		elif a.state == "wach" and float(a.level) > wake_threshold(alert, false) and a.target != null:
			a.state = "nachsehen"
			a.timer = 25.0
		if a.state == "aufgewacht":
			a.timer = float(a.timer) - dt
			if float(a.timer) <= 0.0:
				if a.target != null:
					a.state = "nachsehen"
					a.timer = 25.0
				else:
					a.state = "schlaeft"
					a.level = float(a.level) * 0.4
		if a.state == "nachsehen" and a.target != null:
			var t: Dictionary = a.target
			var room: Dictionary = t.room
			var bx: Dictionary = room.box
			residents.set_override(id, {"key": "look:%s" % room.id, "room": room.id, "floor": int(room.floor), "u": clampf(float(t.u), float(bx.u0) + 0.5, float(bx.u1) - 0.5), "v": clampf(float(t.v), float(bx.v0) + 0.5, float(bx.v1) - 0.5), "y": 0.0, "pose": "stehen", "fu": 0.0, "fv": 1.0, "action": "umschauen"}, "sieht nach")
			res.set_room_light(run_unit, str(room.kind), true)
			a.timer = float(a.timer) - dt
			if float(a.timer) <= 0.0:
				a.state = "wach"
				a.level = 0.0
				a.target = null
				residents.set_override(id, null, "")
		# Sehen: wach, gleiches Geschoss, nah genug (im selben Raum oder sehr nah)
		if not w.is_empty() and a.state != "schlaeft" and a.state != "aufgewacht" and not detected and not _detected_sent:
			var dist := Vector2(float(w.u) - lp.x, float(w.v) - lp.y).length()
			var same: bool = int(w.floor) == pf and not proom.is_empty() and w.room == proom.id
			var rng := sight_range(lamp, crouch, room_lit or a.state == "nachsehen")
			if int(w.floor) == pf and dist < rng and (same or dist < 2.2):
				a.see = float(a.see) + dt * (1.2 if same else 0.7)
			else:
				a.see = maxf(0.0, float(a.see) - dt)
			if float(a.see) > 0.9:
				_detected_sent = true
				a.state = "alarmiert"
				_core("residential/burglary.homeDetected", [str(a.name)])
				var spot: Dictionary = {"key": "alarm", "room": str(w.room), "floor": int(w.floor), "u": float(w.u), "v": float(w.v), "y": 0.0, "pose": "stehen", "fu": 0.0, "fv": 1.0, "action": "telefonieren"}
				residents.set_override(id, spot, "ruft die Polizei")


func _kind_of(h: Dictionary, room_id: String) -> String:
	for r in h.rooms:
		if r.id == room_id:
			return str(r.kind)
	return "flur"


# ------------------------------------------------------------------ je Bild
func _process(dt: float) -> void:
	var homes: Dictionary = CoreClient.state.get("homes", {})
	var arrests := int((homes.get("stats", {}) as Dictionary).get("arrests", 0))
	if _last_arrests >= 0 and arrests != _last_arrests:
		exit_house()
		world._respawn()
	_last_arrests = arrests
	noise_now = maxf(0.0, noise_now - dt * 0.6)
	if not minigame.is_empty():
		var m := minigame
		m.t = float(m.t) + dt
		m.pos = float(m.pos) + float(m.dir) * float(m.speed) * dt
		if float(m.pos) > 1.0:
			m.pos = 2.0 - float(m.pos)
			m.dir = -1.0
		elif float(m.pos) < 0.0:
			m.pos = -float(m.pos)
			m.dir = 1.0
		_lock_mark.anchor_left = float(m.pos)
		_lock_mark.anchor_right = float(m.pos)
		_lock_time.text = "%d s" % maxi(0, ceili(float(m.limit) - float(m.t)))
		if float(m.t) >= float(m.limit):
			end_pick(true)
	if active.is_empty():
		return
	var h := active
	var p := player.global_position
	var moved := Vector2(p.x - _last.x, p.z - _last.z).length()
	var speed := moved / dt if dt > 0.0 else 0.0
	_last = p
	_walked += moved
	if _walked > 0.75:
		_walked = 0.0
		emit("rennen" if speed > 3.5 else "schritt")
	_bump -= dt
	if speed > 3.5 and _bump <= 0.0 and randf() < dt * 2.0:
		for it in ((res.geo.interiors as Dictionary).get(h.id, {}) as Dictionary).get("items", []):
			if it.flat:
				continue
			var lp := local_of(h, p.x, p.z)
			if lp.x > float(it.u0) - 0.45 and lp.x < float(it.u1) + 0.45 and lp.y > float(it.v0) - 0.45 and lp.y < float(it.v1) + 0.45:
				emit("umstossen")
				Sfx.play("drop", 0.6)
				world.hud_toast("Du hast etwas umgestoßen!", "warning", "Einbruch")
				_bump = 3.0
				break
	if not searching.is_empty():
		var sr := searching
		sr.t = float(sr.t) + dt
		sr.noise_t = float(sr.noise_t) - dt
		if float(sr.noise_t) <= 0.0:
			sr.noise_t = 1.1
			var s := str(sr.item.search)
			emit("geraet" if sr.device else ("schrank" if s == "kleiderschrank" or s == "regal" else "schublade"))
			Sfx.play("pickup" if sr.device else "drawer", 0.25)
		_progress.visible = true
		_progress.value = minf(100.0, float(sr.t) / float(sr.total) * 100.0)
		if Vector2(p.x - (sr.at as Vector3).x, p.z - (sr.at as Vector3).z).length() > 1.3:
			searching = {}
			_progress.visible = false
		elif float(sr.t) >= float(sr.total):
			searching = {}
			_progress.visible = false
			_finish_search(sr)
	else:
		_progress.visible = false
	_update_aware(dt, h)
	# Hinaus: außerhalb des Hauses → Einbruch endet
	var lp2 := local_of(h, p.x, p.z)
	var inside := in_box(h.body, lp2.x, lp2.y, 0.35)
	if inside:
		was_inside = true
	elif minigame.is_empty():
		var run: Variant = homes.get("run")
		var entry := str((run as Dictionary).get("entry", "haustuer")) if run is Dictionary else "haustuer"
		var door := lx(h, float(h.backDoorU) if entry == "hintertuer" else float(h.doorU), float(h.body.v1) if entry == "hintertuer" else float(h.body.v0))
		if was_inside or Vector2(p.x - door.x, p.z - door.y).length() > 8.0:
			leave()
			return
	_update_hud(h, homes)


func _update_hud(h: Dictionary, homes: Dictionary) -> void:
	_hud_title.text = "Einbruch · %s %s" % [h.street, int(h.number)]
	_noise_bar.anchor_right = minf(1.0, noise_now * 1.6)
	var txt := "Niemand zu Hause."
	var col := UiStyle.TEXT
	if not aware.is_empty():
		txt = "Alle schlafen." if aware.values().all(func(a: Dictionary) -> bool: return a.state == "schlaeft") else "Jemand ist wach."
	if aware.values().any(func(a: Dictionary) -> bool: return a.state == "aufgewacht"):
		txt = "Jemand ist aufgewacht …"
		col = UiStyle.WARN
	if aware.values().any(func(a: Dictionary) -> bool: return a.state == "nachsehen"):
		txt = "Jemand kommt nachsehen!"
		col = UiStyle.WARN
	var run: Variant = homes.get("run")
	if run is Dictionary and run.get("detected", false):
		var t: Dictionary = CoreClient.state.get("time", {})
		var now := (int(t.get("day", 1)) - 1) * 1440 + int(t.get("minute", 0))
		txt = "Entdeckt! Polizei in %d Min. – raus hier!" % maxi(0, int(run.get("policeAt", now)) - now)
		col = UiStyle.ERR
	_hud_state.text = txt
	_hud_state.add_theme_color_override("font_color", col)


func _unhandled_input(event: InputEvent) -> void:
	if not minigame.is_empty():
		if (event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_SPACE) or (event is InputEventMouseButton and event.pressed and (event as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT):
			pick_press()
			get_viewport().set_input_as_handled()
		elif event is InputEventKey and event.pressed and (event as InputEventKey).keycode == KEY_Q:
			end_pick(false)
			get_viewport().set_input_as_handled()
		return
	if not active.is_empty() and event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_C:
		set_crouch(not crouch)


# ------------------------------------------------------------------ Oberfläche
func _build_ui(ui: CanvasLayer) -> void:
	panel = InfoPanel.new()
	ui.add_child(panel)
	hud = PanelContainer.new()
	hud.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL, UiStyle.RADIUS, UiStyle.BORDER, 12.0))
	hud.grow_horizontal = Control.GROW_DIRECTION_BOTH
	hud.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	hud.position.y = 16
	hud.custom_minimum_size = Vector2(360, 0)
	hud.visible = false
	ui.add_child(hud)
	var v := VBoxContainer.new()
	hud.add_child(v)
	_hud_title = UiStyle.label("", 15)
	v.add_child(_hud_title)
	var nrow := HBoxContainer.new()
	nrow.add_child(UiStyle.label("Lautstärke", 12, UiStyle.MUTED))
	var track := ColorRect.new()
	track.color = Color(1, 1, 1, 0.08)
	track.custom_minimum_size = Vector2(220, 8)
	track.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	nrow.add_child(track)
	_noise_bar = ColorRect.new()
	_noise_bar.color = UiStyle.WARN
	_noise_bar.set_anchors_preset(Control.PRESET_FULL_RECT)
	_noise_bar.anchor_right = 0.0
	track.add_child(_noise_bar)
	v.add_child(nrow)
	_hud_state = UiStyle.label("", 14)
	v.add_child(_hud_state)
	_progress = ProgressBar.new()
	_progress.custom_minimum_size = Vector2(300, 10)
	_progress.show_percentage = false
	_progress.visible = false
	v.add_child(_progress)
	v.add_child(UiStyle.label("E durchsuchen/einpacken · C ducken · Shift = laut · Tür bzw. Fenster = raus", 12, UiStyle.MUTED))
	lock_ui = PanelContainer.new()
	lock_ui.add_theme_stylebox_override("panel", UiStyle.box(UiStyle.PANEL_SOLID, UiStyle.RADIUS, UiStyle.BORDER_STRONG, 16.0))
	lock_ui.grow_horizontal = Control.GROW_DIRECTION_BOTH
	lock_ui.grow_vertical = Control.GROW_DIRECTION_BOTH
	lock_ui.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	lock_ui.custom_minimum_size = Vector2(440, 0)
	lock_ui.visible = false
	ui.add_child(lock_ui)
	var lv := VBoxContainer.new()
	lv.add_theme_constant_override("separation", 10)
	lock_ui.add_child(lv)
	var top := HBoxContainer.new()
	_lock_title = UiStyle.label("Schloss knacken", 18)
	_lock_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(_lock_title)
	_lock_time = UiStyle.label("", 15, UiStyle.MUTED)
	top.add_child(_lock_time)
	lv.add_child(top)
	_lock_pins = HBoxContainer.new()
	_lock_pins.add_theme_constant_override("separation", 6)
	lv.add_child(_lock_pins)
	var bar := ColorRect.new()
	bar.color = Color(1, 1, 1, 0.08)
	bar.custom_minimum_size = Vector2(400, 22)
	lv.add_child(bar)
	_lock_zone = ColorRect.new()
	_lock_zone.color = Color(UiStyle.OK, 0.55)
	_lock_zone.set_anchors_preset(Control.PRESET_FULL_RECT)
	bar.add_child(_lock_zone)
	_lock_mark = ColorRect.new()
	_lock_mark.color = Color.WHITE
	_lock_mark.set_anchors_preset(Control.PRESET_FULL_RECT)
	_lock_mark.offset_left = -2
	_lock_mark.offset_right = 2
	bar.add_child(_lock_mark)
	lv.add_child(UiStyle.label("Linksklick/Leertaste im grünen Bereich · Q bricht ab", 12, UiStyle.MUTED))
