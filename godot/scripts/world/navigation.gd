class_name Navigation
extends Node3D
## GPS und Fahrten (Phase 7):
##  - Ziele = Kunden mit angenommenem Außendienstauftrag (Kernzustand: tickets) und die Firma.
##  - Route über den Straßengraph (Gps), Anzeige als Band auf der rechten Fahrspur und in der Minikarte;
##    Neuberechnung, sobald man sich mehr als 20 m von der Route entfernt.
##  - Abfahrt/Ankunft: Verlässt das gefahrene Fahrzeug seinen Standort (Firmengelände oder Kundengrundstück),
##    meldet Godot departVehicle; hält es auf dem Grundstück eines Ziels an, arriveVehicle mit der gefahrenen Strecke.
##    Der Kern bucht die Fahrtkosten und startet die Arbeitszeit beim Kunden – keine Teleportation, kein Zeitsprung.
##  N = nächstes Ziel · M = Stadtplan (G5a: Linksklick setzt ein eigenes Ziel, Route neu, Ziel löschen)

signal map_toggled(open: bool)

const OFF_ROUTE := 20.0
const ARRIVE_SPEED := 2.0      ## km/h
const ARRIVE_HOLD := 0.8       ## s im Stand auf dem Grundstück

var world: Node               ## world_main
var builder: WorldBuilder
var gps := Gps.new()
var minimap: Minimap
var dests: Array = []          ## {id, name, address, rect, access, approach: Vector2}
var target_id := ""
var route := PackedVector2Array()
var route_len := 0.0
var remaining := 0.0
## Standort je Fahrzeug (Spiegel des Kerns, lokal sofort aktualisiert): Fahrzeug-ID → 'office' | Kunden-ID | 'unterwegs'
var vehicle_at := {}
var odometer := {}             ## Fahrzeug-ID → Meter seit der letzten Ankunft
var calls: Array = []          ## Protokoll der Kernaufrufe (Tests, ohne Kern)
var _last_pos := {}
var _hold := 0.0
var _ribbon: MeshInstance3D
var _redraw_acc := 0.0
var _manual_target := false
var _reversing := false
## G5a: eigenes Ziel (Klick auf den Stadtplan)
var point_target := Vector2.ZERO
var has_point := false
var _map_bar: HBoxContainer
var _map_target: Label


func setup(w: Node, b: WorldBuilder) -> void:
	world = w
	builder = b
	gps.build(b.city)
	_ribbon = MeshInstance3D.new()
	_ribbon.mesh = ImmediateMesh.new()
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = Color(0.2, 0.55, 1.0, 0.55)
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	_ribbon.material_override = m
	_ribbon.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_ribbon)
	var ui := CanvasLayer.new()
	ui.layer = 2
	add_child(ui)
	minimap = Minimap.new()
	minimap.city = b.city
	minimap.building = b.building
	minimap.set_anchors_preset(Control.PRESET_FULL_RECT)
	ui.add_child(minimap)
	minimap.point_picked.connect(set_point_target)
	# Leiste des großen Stadtplans
	_map_bar = HBoxContainer.new()
	_map_bar.theme = UiStyle.theme()
	_map_bar.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	_map_bar.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_map_bar.offset_top = 18
	_map_bar.add_theme_constant_override("separation", 8)
	_map_target = UiStyle.label("", 15, Color.WHITE)
	_map_target.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.85))
	_map_target.add_theme_constant_override("outline_size", 6)
	_map_bar.add_child(_map_target)
	var reroute := UiStyle.button("Route neu berechnen", recompute)
	reroute.name = "RouteNeu"
	_map_bar.add_child(reroute)
	var clear := UiStyle.button("Ziel löschen", clear_target, "danger")
	clear.name = "ZielLoeschen"
	_map_bar.add_child(clear)
	_map_bar.add_child(UiStyle.button("Schließen (M)", func() -> void: set_map_open(false)))
	_map_bar.visible = false
	ui.add_child(_map_bar)


## ---------------------------------------------------------------- Ziele
func refresh(state: Dictionary) -> void:
	for v in state.get("fleet", {}).get("vehicles", []):
		vehicle_at[str(v.id)] = str(v.get("at", "office"))
	var ids: Array = []
	for t in state.get("tickets", []):
		if str(t.get("kind", "")) == "onsite" and str(t.get("status", "")) == "in_bearbeitung" and not ids.has(str(t.customerId)):
			ids.append(str(t.customerId))
	dests.clear()
	for id in ids:
		for plot in builder.city.plots:
			if str(plot.customerId) == id:
				var r: Dictionary = plot.rect
				dests.append({"id": id, "name": str(plot.name), "address": "%s %d" % [plot.street, int(plot.number)], "rect": Rect2(r.minX, r.minZ, float(r.maxX) - float(r.minX), float(r.maxZ) - float(r.minZ)), "access": plot.access, "approach": Vector2(plot.parking[0].x, plot.parking[0].z)})
	var g: Dictionary = builder.building.grounds
	var lot: Dictionary = g.lot
	var dw: Dictionary = g.driveway
	if has_point:
		var street := builder.street_near(point_target.x, point_target.y)
		dests.append({"id": "punkt", "name": "Markierter Punkt", "address": street if street != "" else "Stadt", "rect": Rect2(point_target - Vector2(4, 4), Vector2(8, 8)), "access": gps.project(point_target), "approach": point_target})
	dests.append({"id": "office", "name": "Firma Nexus IT Systems", "address": "Gewerbestraße", "rect": Rect2(lot.minX, dw.minZ, float(lot.maxX) - float(lot.minX), float(lot.maxZ) - float(dw.minZ)), "access": builder.city.companyAccess, "approach": Vector2((float(dw.minX) + float(dw.maxX)) / 2.0, float(dw.minZ) + 3.5)})
	if not _manual_target or not has_dest(target_id):
		_auto_target()
	minimap.targets = dests.map(func(d: Dictionary) -> String: return str(d.id)).filter(func(id: String) -> bool: return id != "office" or target_id == "office")


func has_dest(id: String) -> bool:
	return dests.any(func(d: Dictionary) -> bool: return d.id == id)


func dest(id: String) -> Dictionary:
	for d in dests:
		if d.id == id:
			return d
	return {}


## Automatisch: erster offener Kundenauftrag; ohne Auftrag zurück zur Firma, wenn das Fahrzeug unterwegs ist
func _auto_target() -> void:
	var job := dests.filter(func(d: Dictionary) -> bool: return d.id != "office")
	var here := _current_place()
	job = job.filter(func(d: Dictionary) -> bool: return d.id != here)
	var away := here != "office" and here != ""
	set_target(str(job[0].id) if not job.is_empty() else ("office" if away else ""), false)


func next_target() -> void:
	if dests.is_empty():
		return
	var i := -1
	for k in dests.size():
		if dests[k].id == target_id:
			i = k
	set_target(str(dests[(i + 1) % dests.size()].id), true)


## G5a: eigenes Ziel auf dem Stadtplan
func set_point_target(p: Vector2) -> void:
	has_point = true
	point_target = p
	refresh(CoreClient.state)
	target_id = ""
	set_target("punkt", true)
	_update_map_bar()


func clear_target() -> void:
	has_point = false
	refresh(CoreClient.state)
	target_id = "x"
	set_target("", true)
	_update_map_bar()


func set_map_open(on: bool) -> void:
	if on == minimap.big:
		return
	minimap.set_big(on)
	_map_bar.visible = on
	_update_map_bar()
	map_toggled.emit(on)


func _update_map_bar() -> void:
	if _map_target == null:
		return
	var d := dest(target_id)
	_map_target.text = "Ziel: %s · %s" % [d.get("name", ""), d.get("address", "")] if not d.is_empty() else "Kein Ziel"


func set_target(id: String, manual: bool) -> void:
	_manual_target = manual
	if id == target_id:
		return
	target_id = id
	minimap.target = id
	recompute()
	_update_map_bar()


func _current_place() -> String:
	var v: CompanyVehicle = world.driving
	if v:
		return str(vehicle_at.get(v.vehicle_id, "office"))
	return ""


## ---------------------------------------------------------------- Route
func _me() -> Vector3:
	return world.driving.global_position if world.driving else world.player.global_position


func recompute() -> void:
	route = PackedVector2Array()
	route_len = 0.0
	if target_id == "" or not has_dest(target_id):
		_draw_ribbon()
		return
	var d := dest(target_id)
	var p := _me()
	var start := Vector2(p.x, p.z)
	# Vom Grundstück aus zuerst über die Ausfahrt (Firma: Einfahrt; Kunde: Hof) auf die Straße – nicht quer durch Hecken
	var lead := PackedVector2Array()
	var here := zone_of(start)
	if here == "office":
		var dw: Dictionary = builder.building.grounds.driveway
		lead = PackedVector2Array([start, Vector2((float(dw.minX) + float(dw.maxX)) / 2.0, float(dw.minZ) + 1.0)])
	elif here != "":
		for plot in builder.city.plots:
			if str(plot.customerId) == here:
				lead = PackedVector2Array([start, gps.point_of(plot.access).lerp(Vector2(plot.parking[0].x, plot.parking[0].z), 0.55)])
	var from := lead[lead.size() - 1] if not lead.is_empty() else start
	var r := gps.route_from(from, d.access)
	route = lead.slice(0, lead.size() - 1) if not lead.is_empty() else PackedVector2Array()
	route.append_array(r.points)
	route.append(d.approach)
	route_len = 0.0
	for i in range(1, route.size()):
		route_len += route[i - 1].distance_to(route[i])
	_draw_ribbon()


func _draw_ribbon() -> void:
	var im: ImmediateMesh = _ribbon.mesh
	im.clear_surfaces()
	if route.size() < 2:
		return
	# Straßenabschnitte auf die rechte Spur versetzt; Einfahrt ins Grundstück mittig
	var lane := Gps.offset_right(route.slice(0, route.size() - 1), 2.0)
	lane.append(route[route.size() - 1])
	im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(1, lane.size()):
		var a := lane[i - 1]
		var b := lane[i]
		var d := (b - a).normalized()
		var n := Vector2(-d.y, d.x) * 0.6
		var y := 0.09
		var v0 := Vector3(a.x - n.x, y, a.y - n.y)
		var v1 := Vector3(a.x + n.x, y, a.y + n.y)
		var v2 := Vector3(b.x + n.x, y, b.y + n.y)
		var v3 := Vector3(b.x - n.x, y, b.y - n.y)
		for v in [v0, v1, v2, v0, v2, v3]:
			im.surface_add_vertex(v)
	im.surface_end()


## ---------------------------------------------------------------- Ablauf
func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_N:
			next_target()
		elif event.keycode == KEY_M:
			set_map_open(not minimap.big)


func _process(delta: float) -> void:
	var p := _me()
	var p2 := Vector2(p.x, p.z)
	if route.size() > 1:
		var rem := Gps.remaining(route, p2)
		remaining = rem.x
		if rem.y > OFF_ROUTE:
			recompute()
	minimap.center = p2
	if world.driving:
		var f: Vector3 = world.driving.global_transform.basis.z
		minimap.heading = Vector2(f.x, f.z)
	else:
		var y: float = world.player.view_yaw
		minimap.heading = Vector2(-sin(y), -cos(y))
	minimap.route = route
	_redraw_acc += delta
	if _redraw_acc > 0.06:
		_redraw_acc = 0.0
		minimap.queue_redraw()


func _physics_process(delta: float) -> void:
	var v: CompanyVehicle = world.driving
	if v == null:
		return
	# Kilometerzähler
	var pos := Vector2(v.global_position.x, v.global_position.z)
	if _last_pos.has(v.vehicle_id):
		var step := pos.distance_to(_last_pos[v.vehicle_id])
		if step < 5.0:  # Teleport (Tests) nicht mitzählen
			odometer[v.vehicle_id] = float(odometer.get(v.vehicle_id, 0.0)) + step
	_last_pos[v.vehicle_id] = pos
	check_vehicle(v, delta)


## Wo steht das Fahrzeug? 'office', Kunden-ID (nur Kunden mit Grundstück) oder ''
func zone_of(pos: Vector2) -> String:
	var g: Dictionary = builder.building.grounds
	for r in [g.lot, g.driveway, g.forecourt]:
		if pos.x >= float(r.minX) - 0.5 and pos.x <= float(r.maxX) + 0.5 and pos.y >= float(r.minZ) - 0.5 and pos.y <= float(r.maxZ) + 0.5:
			return "office"
	for plot in builder.city.plots:
		var r: Dictionary = plot.rect
		if pos.x >= float(r.minX) - 1.0 and pos.x <= float(r.maxX) + 1.0 and pos.y >= float(r.minZ) - 1.0 and pos.y <= float(r.maxZ) + 1.0:
			return str(plot.customerId)
	return ""


func check_vehicle(v: CompanyVehicle, delta: float) -> void:
	var at := str(vehicle_at.get(v.vehicle_id, "office"))
	var zone := zone_of(Vector2(v.global_position.x, v.global_position.z))
	# Abfahrt: Standort verlassen
	if at != "unterwegs" and zone != at:
		vehicle_at[v.vehicle_id] = "unterwegs"
		odometer[v.vehicle_id] = 0.0
		_core("field/fieldservice.departVehicle", [v.vehicle_id])
		return
	# Ankunft: auf dem Grundstück eines Ziels (Kunde mit Auftrag oder Firma) angehalten
	if at == "unterwegs" and zone != "" and (zone == "office" or has_dest(zone)):
		if v.speed_kmh() < ARRIVE_SPEED:
			_hold += delta
			if _hold >= ARRIVE_HOLD:
				_hold = 0.0
				vehicle_at[v.vehicle_id] = zone
				var meters := float(odometer.get(v.vehicle_id, 0.0))
				odometer[v.vehicle_id] = 0.0
				_core("field/fieldservice.arriveVehicle", [v.vehicle_id, zone, snappedf(meters, 0.1)])
				_manual_target = false
				_auto_target()
				recompute()
		else:
			_hold = 0.0


func _core(fn: String, args: Array) -> void:
	calls.append({"fn": fn, "args": args})
	if CoreClient.online:
		var r: Dictionary = await CoreClient.call_core(fn, args)
		if not r.ok or r.value != null:
			push_warning("%s: %s" % [fn, r.error if not r.ok else str(r.value)])


func hud_line() -> String:
	if target_id == "":
		return "Kein Fahrtziel (Außendienstauftrag annehmen) · M Stadtplan"
	var d := dest(target_id)
	return "Ziel: %s · %s · %s · N nächstes Ziel · M Stadtplan" % [d.get("name", ""), d.get("address", ""), _fmt_dist(remaining if route.size() > 1 else route_len)]


static func _fmt_dist(m: float) -> String:
	return "%.1f km" % (m / 1000.0) if m >= 1000.0 else "%d m" % int(round(m))


## ---------------------------------------------------------------- Autopilot (nur Tests)
## Folgt der Route (rechte Spur) mit „Pure Pursuit“: Lenken zum Punkt 8 m voraus, Tempo nach Kurven und Ziel.
func autopilot(v: CompanyVehicle, cruise := 8.0) -> bool:
	if route.size() < 2:
		v.throttle_override = -1.0 if v.speed_kmh() > 2.0 else 0.0
		return true
	var lane := Gps.offset_right(route.slice(0, route.size() - 1), 2.0)
	lane.append(route[route.size() - 1])
	var pos := Vector2(v.global_position.x, v.global_position.z)
	var goal := lane[lane.size() - 1]
	var to_goal := pos.distance_to(goal)
	# Zielpunkt voraus auf der Polylinie
	var best_i := 1
	var best_d := INF
	for i in range(1, lane.size()):
		var a := lane[i - 1]
		var ab := lane[i] - a
		var t := clampf((pos - a).dot(ab) / maxf(ab.length_squared(), 1e-6), 0.0, 1.0)
		var d := pos.distance_to(a + ab * t)
		if d < best_d:
			best_d = d
			best_i = i
	var look := 8.0
	var tgt := goal
	var acc := 0.0
	var cur := pos
	for i in range(best_i, lane.size()):
		var seg := cur.distance_to(lane[i])
		if acc + seg >= look:
			tgt = cur + (lane[i] - cur).normalized() * (look - acc)
			break
		acc += seg
		cur = lane[i]
	var f3: Vector3 = v.global_transform.basis.z
	var fwd := Vector2(f3.x, f3.z).normalized()
	var rgt := Vector2(-fwd.y, fwd.x)
	var to_t := (tgt - pos).normalized()
	var ang := atan2(to_t.dot(rgt), to_t.dot(fwd))
	var speed0 := v.linear_velocity.dot(v.global_transform.basis.z)
	# Wenden: Ziel liegt hinter dem Fahrzeug → mit Gegenlenkung zurücksetzen, bis die Richtung passt
	if absf(ang) > 1.9:
		_reversing = true
	elif absf(ang) < 0.9:
		_reversing = false
	if _reversing and to_goal > 4.0:
		if speed0 > 0.5:
			v.throttle_override = -1.0
			v.steer_override = 0.0
		else:
			v.throttle_override = -0.55
			v.steer_override = -signf(ang)
		return false
	v.steer_override = clampf(ang / 0.5, -1.0, 1.0)
	var want := cruise * (0.55 if absf(ang) > 0.35 else 1.0)
	if to_goal < 14.0:
		want = minf(want, 3.0)
	var speed := v.linear_velocity.dot(v.global_transform.basis.z)
	if to_goal < 2.5:
		v.throttle_override = -1.0 if speed > 0.6 else 0.0
		v.steer_override = 0.0
		return speed < 0.6
	v.throttle_override = clampf((want - speed) * 0.6, -1.0, 1.0)
	return false
