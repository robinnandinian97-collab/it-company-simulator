class_name Traffic
extends Node3D
## KI-Verkehr (Phase 6) auf dem Verkehrsnetz der Weltdaten (traffic: Spuren, Abbiegewege, Ampeln; erzeugt in
## src/data/traffic.ts). Fahrzeuge fahren kinematisch entlang der Spuren (keine Fahrphysik – stabil und günstig):
##  - Abstand halten nach dem Intelligent Driver Model (IDM),
##  - Ampeln (zwei Phasen je Kreuzung, Gelb: anhalten, wenn möglich), Vorrang geradeaus/rechts vor links,
##    Einfahrt nur, wenn alle Konfliktwege frei sind und hinter der Kreuzung Platz ist („Kreuzung nicht blockieren“),
##  - Hindernisse (Spielfigur, Firmenfahrzeuge): bremsen bzw. seitlich ausweichen, wenn der Gegenverkehr frei ist.
## Jedes Fahrzeug hat einen Kollisionskörper (AnimatableBody3D), damit Spieler und Firmenwagen nicht hindurchfahren.
## Die Optik (Karosserie, Kabine, Ampellichter) wird über MultiMesh gezeichnet – wenige Draw Calls.

const CAR_L := 4.3
const CAR_W := 1.8
const S0 := 2.5          ## Mindestabstand (m)
const T_HEAD := 1.3      ## Zeitlücke (s)
const A_MAX := 2.0       ## Beschleunigung (m/s²)
const B_COMF := 3.0      ## komfortable Verzögerung (m/s²)
const B_MAX := 7.5       ## Notbremsung
const LOOK := 45.0       ## Vorausschau (m)

class Seg:
	var id := ""
	var is_lane := true
	var pts := PackedVector2Array()
	var cum := PackedFloat32Array()
	var length := 0.0
	var speed := 13.9
	var cars: Array = []          ## Fahrzeuge auf diesem Abschnitt (Mittelpunkt)
	var occupants: Array = []     ## Abbiegeweg: belegt ab Front über der Haltelinie bis Heck aus der Kreuzung
	# Spur
	var to_node := ""
	var axis := "x"
	var outs: Array = []          ## Abbiegewege ab Spurende
	var opposite: Seg = null      ## Gegenspur (für das Ausweichen)
	# Abbiegeweg
	var node := ""
	var turn := "straight"
	var from_lane: Seg = null
	var to_lane: Seg = null
	var conflicts: Array = []
	var yield_to: Array = []

	func point(s: float) -> Vector2:
		s = clampf(s, 0.0, length)
		var i := cum.bsearch(s)
		i = clampi(i, 1, pts.size() - 1)
		var seg_len := cum[i] - cum[i - 1]
		var t := 0.0 if seg_len < 1e-6 else (s - cum[i - 1]) / seg_len
		return pts[i - 1].lerp(pts[i], t)

	func tangent(s: float) -> Vector2:
		var a := point(maxf(0.0, s - 0.6))
		var b := point(minf(length, s + 0.6))
		var d := b - a
		return d.normalized() if d.length() > 1e-5 else Vector2(0, 1)


class Car:
	var idx := 0
	var seg: Seg
	var s := 0.0
	var v := 0.0
	var next: Seg = null
	var lateral := 0.0
	var lateral_target := 0.0
	var body: AnimatableBody3D
	var pos := Vector2.ZERO
	var dir := Vector2(0, 1)
	var traveled := 0.0
	var stopped_for := 0.0
	var color := Color.WHITE
	## längstes Warten (Diagnose)
	var max_wait := 0.0
	var max_wait_at := ""
	## Grund der letzten Sperre an der Haltelinie (Diagnose)
	var block := ""
	## Front hat die Haltelinie überfahren (fährt sicher durch die Kreuzung)
	var committed := false
	## Abbiegeweg, dessen Belegung noch bis zum Verlassen des Hecks gilt
	var leaving: Seg = null


var lanes := {}        ## id → Seg
var conns := {}        ## id → Seg
var signals := {}      ## Knoten → {offset, heads}
var cars: Array[Car] = []
var time := 0.0
var rng := RandomNumberGenerator.new()
## liefert Hindernisse: Array von {pos: Vector2, r: float, static: bool}
var obstacle_provider: Callable = func() -> Array: return []
## Statistik für Tests
var red_violations := 0
var _cfg: Dictionary
var _signal_cfg: Dictionary
var _mm_body: MultiMesh
var _mm_cabin: MultiMesh
## Phase 10: Räder, Scheinwerfer, Rückleuchten (nachts leuchtend)
var _mm_wheels: MultiMesh
var _mm_head: MultiMesh
var _mm_tail: MultiMesh
var _head_mat: StandardMaterial3D
var _tail_mat: StandardMaterial3D
var _mm_lamps: MultiMesh
var _lamp_index := []  ## je Signal: [node, axis, base index]
var _last_states := {}


func setup(world: Dictionary, count: int, seed := 4711) -> void:
	rng.seed = seed
	_cfg = world.get("traffic", {})
	_signal_cfg = _cfg.get("signal", {"green": 14, "yellow": 3, "allRed": 2})
	for l in _cfg.lanes:
		var sg := Seg.new()
		sg.id = str(l.id)
		sg.is_lane = true
		sg.pts = PackedVector2Array([Vector2(l.start.x, l.start.z), Vector2(l.end.x, l.end.z)])
		sg.to_node = str(l.to)
		sg.axis = str(l.axis)
		sg.speed = float(l.speed)
		_finish(sg)
		lanes[sg.id] = sg
	for l in _cfg.lanes:
		var me: Seg = lanes[str(l.id)]
		var other := str(l.id).trim_suffix("+") + "-" if str(l.id).ends_with("+") else str(l.id).trim_suffix("-") + "+"
		me.opposite = lanes.get(other)
	for c in _cfg.connections:
		var sg := Seg.new()
		sg.id = str(c.id)
		sg.is_lane = false
		for p in c.points:
			sg.pts.append(Vector2(p.x, p.z))
		sg.node = str(c.node)
		sg.turn = str(c.turn)
		sg.speed = float(c.speed)
		sg.from_lane = lanes[str(c.fromLane)]
		sg.to_lane = lanes[str(c.toLane)]
		sg.from_lane.outs.append(sg)
		_finish(sg)
		conns[sg.id] = sg
	for c in _cfg.connections:
		var sg: Seg = conns[str(c.id)]
		for k in c.conflicts:
			sg.conflicts.append(conns[str(k)])
		for k in c.yieldTo:
			sg.yield_to.append(conns[str(k)])
	for s in _cfg.signals:
		signals[str(s.node)] = s
	_build_visuals()
	_spawn(count)


func _finish(sg: Seg) -> void:
	sg.cum.resize(sg.pts.size())
	sg.cum[0] = 0.0
	for i in range(1, sg.pts.size()):
		sg.cum[i] = sg.cum[i - 1] + sg.pts[i].distance_to(sg.pts[i - 1])
	sg.length = sg.cum[sg.pts.size() - 1]


## ---------------------------------------------------------------- Ampeln
func signal_state(node: String, axis: String, t: float = -1.0) -> String:
	if not signals.has(node):
		return "none"
	if t < 0.0:
		t = time
	var g: float = _signal_cfg.green
	var y: float = _signal_cfg.yellow
	var r: float = _signal_cfg.allRed
	var half := g + y + r
	var k := fposmod(t + float(signals[node].offset), 2.0 * half)
	var active := "x" if k < half else "z"
	var local := k if k < half else k - half
	if axis != active:
		return "red"
	return "green" if local < g else ("yellow" if local < g + y else "red")


## ---------------------------------------------------------------- Fahrzeuge
func _spawn(count: int) -> void:
	var lane_list: Array = lanes.values()
	var colors := [Color("c8ccd0"), Color("2b2f36"), Color("8a1c1c"), Color("1f4e8c"), Color("e6e6e6"), Color("4b5d3a"), Color("b8862b"), Color("5a6470")]
	var tries := 0
	while cars.size() < count and tries < count * 40:
		tries += 1
		var sg: Seg = lane_list[rng.randi() % lane_list.size()]
		var s := rng.randf_range(6.0, sg.length - 12.0)
		var ok := true
		for c in sg.cars:
			if absf(c.s - s) < 14.0:
				ok = false
		if not ok:
			continue
		var car := Car.new()
		car.idx = cars.size()
		car.seg = sg
		car.s = s
		car.v = sg.speed * rng.randf_range(0.4, 0.9)
		car.color = colors[rng.randi() % colors.size()]
		car.next = _pick_next(sg)
		car.body = AnimatableBody3D.new()
		car.body.sync_to_physics = false
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(CAR_W, 1.4, CAR_L)
		cs.shape = bs
		cs.position.y = 0.75
		car.body.add_child(cs)
		car.body.add_to_group("traffic_car")
		add_child(car.body)
		sg.cars.append(car)
		cars.append(car)
	_mm_body.instance_count = cars.size()
	_mm_cabin.instance_count = cars.size()
	for mm in [_mm_wheels, _mm_head, _mm_tail]:
		mm.instance_count = cars.size()
	for car in cars:
		_mm_body.set_instance_color(car.idx, car.color)
		_mm_cabin.set_instance_color(car.idx, Color("1d2833"))
		_place(car, 0.0)


func _pick_next(lane: Seg) -> Seg:
	if lane.outs.is_empty():
		return null
	var weights := []
	var total := 0.0
	for o in lane.outs:
		var w: float = 0.5 if o.turn == "straight" else 0.25
		weights.append(w)
		total += w
	var r := rng.randf() * total
	for i in lane.outs.size():
		r -= weights[i]
		if r <= 0.0:
			return lane.outs[i]
	return lane.outs[0]


## Darf das Fahrzeug jetzt in den Abbiegeweg einfahren?
func _permitted(car: Car, c: Seg, dist_to_line: float) -> bool:
	var st := signal_state(car.seg.to_node, car.seg.axis)
	if st == "red":
		car.block = "rot"
		return false
	# Gelb: anhalten, wenn möglich – außer wartende Linksabbieger an der Haltelinie (räumen bei Gelb, wenn der
	# Gegenverkehr hält; die Querrichtung fährt erst nach der Räumzeit und nur in eine freie Kreuzung)
	var waiting_left := c.turn == "left" and dist_to_line < 1.5 and car.stopped_for > 2.0
	if st == "yellow" and not waiting_left and car.v * car.v / (2.0 * B_COMF * 1.4) < dist_to_line:
		car.block = "gelb"
		return false  # kann noch halten
	for k in c.conflicts:
		if not k.occupants.is_empty():
			car.block = "Konflikt belegt: %s" % k.id
			return false
	# Fairness: Wer schon lange an der Haltelinie wartet, fährt, sobald die Kreuzung selbst frei ist (die
	# Konfliktwege sind belegt → der Gegenverkehr hält dann seinerseits an). Verhindert Aushungern bei Linksabbiegern.
	var patient := car.stopped_for > 15.0 and dist_to_line < 1.5
	for y in c.yield_to:
		if patient:
			break
		var lane: Seg = y.from_lane
		if signal_state(lane.to_node, lane.axis) == "red":
			continue
		for other in lane.cars:
			if other.next == y and other.v > 1.0:
				# stehende Fahrzeuge zählen nicht: fahren sie los, schützt sie die Belegung der Kreuzung
				var d: float = lane.length - other.s
				if d < maxf(18.0, other.v * 3.5):
					car.block = "Vorrang: %s (%.0f m, %.1f m/s)" % [y.id, d, other.v]
					return false
	# hinter der Kreuzung muss Platz sein
	for other in c.to_lane.cars:
		if other.s < CAR_L + S0 + 2.0:
			car.block = "kein Platz hinter der Kreuzung"
			return false
	for other in c.cars:
		if other.s < CAR_L + 1.0:
			car.block = "Vordermann im Abbiegeweg"
			return false
	car.block = ""
	return true


## Abstand zum nächsten Fahrzeug voraus (über bis zu zwei Folgeabschnitte) und dessen Geschwindigkeit
func _leader(car: Car) -> Vector2:
	var best := INF
	var best_v := 0.0
	for o in car.seg.cars:
		if o != car and o.s > car.s and o.s - car.s < best:
			best = o.s - car.s
			best_v = o.v
	if best < INF:
		return Vector2(best - CAR_L, best_v)
	var offset := car.seg.length - car.s
	var nxt: Seg = car.next if car.seg.is_lane else car.seg.to_lane
	for k in 2:
		if nxt == null or offset > LOOK:
			break
		var m := INF
		var mv := 0.0
		for o in nxt.cars:
			if o != car and o.s < m:
				m = o.s
				mv = o.v
		if m < INF:
			return Vector2(offset + m - CAR_L, mv)
		offset += nxt.length
		nxt = nxt.to_lane if not nxt.is_lane else null
	return Vector2(INF, 0.0)


## Hindernisse auf dem Weg voraus: Abstand (m) oder INF; setzt ggf. eine seitliche Ausweichbewegung
func _obstacle(car: Car, obstacles: Array) -> float:
	if obstacles.is_empty():
		car.lateral_target = 0.0
		return INF
	var best := INF
	var want_lat := 0.0
	var step := 1.5
	var d := 0.0
	var sg := car.seg
	var s := car.s
	var nxt: Seg = car.next if car.seg.is_lane else car.seg.to_lane
	var relevant: Array = []
	for o in obstacles:
		if (o.pos as Vector2).distance_to(car.pos) < LOOK + 6.0:
			relevant.append(o)
	if relevant.is_empty():
		car.lateral_target = move_toward(car.lateral_target, 0.0, 0.05)
		return INF
	while d < LOOK:
		if s > sg.length:
			s -= sg.length
			sg = nxt
			if sg == null:
				break
			nxt = sg.to_lane if not sg.is_lane else null
		var p := sg.point(s)
		var t := sg.tangent(s)
		var rgt := Vector2(-t.y, t.x)
		for o in relevant:
			var rel: Vector2 = o.pos - p
			var along := rel.dot(t)
			if absf(along) > step:
				continue
			var lat := rel.dot(rgt)
			var need: float = o.r + CAR_W / 2.0 + 0.4
			if absf(lat) >= need:
				continue
			var gap: float = d + along - o.r - CAR_L / 2.0
			# Ausweichen nach links (zur Straßenmitte) – nur auf Spuren, bei freiem Gegenverkehr, max. 2,4 m
			var shift := -(need - lat) if lat > -0.3 else need + lat
			if sg.is_lane and absf(shift) <= 2.4 and shift < 0.0 and _oncoming_free(sg, s):
				want_lat = minf(want_lat, shift)
			elif gap < best:
				best = gap
		d += step
		s += step
	car.lateral_target = want_lat
	return best


func _oncoming_free(lane: Seg, s: float) -> bool:
	if lane.opposite == null:
		return false
	var opp_s := lane.length - s
	for o in lane.opposite.cars:
		if absf(o.s - opp_s) < 40.0:
			return false
	return true


func step(dt: float) -> void:
	time += dt
	var obstacles: Array = obstacle_provider.call()
	for car in cars:
		var lead := _leader(car)
		var gap := lead.x
		var dv := car.v - lead.y
		var v0 := car.seg.speed
		# Haltelinie / Kurventempo vor dem Abbiegeweg
		var to_line := INF
		if car.seg.is_lane and car.next:
			to_line = car.seg.length - car.s - CAR_L / 2.0
			var decide := to_line < maxf(3.0, car.v * car.v / (2.0 * B_COMF) + 3.0)
			if not car.committed and decide and _permitted(car, car.next, to_line):
				# Einfahrt entschieden → Kreuzung sofort reservieren (kein Wettlauf zweier Fahrzeuge im selben Moment)
				car.committed = true
				car.next.occupants.append(car)
			if not car.committed:
				# Haltelinie: bis knapp davor fahren (IDM hält S0 Abstand → Linie um S0 nach vorn versetzen)
				var line_gap := to_line + S0 - 0.3
				if line_gap < gap:
					gap = maxf(0.05, line_gap)
					dv = car.v
			var vc := car.next.speed
			if car.v > vc and to_line < (car.v * car.v - vc * vc) / (2.0 * B_COMF) + 5.0:
				v0 = minf(v0, maxf(vc, 3.0))
		var obs := _obstacle(car, obstacles)
		if obs < gap:
			gap = obs
			dv = car.v
		if absf(car.lateral_target) > 0.1:
			v0 = minf(v0, 5.0)
		# IDM
		var s_star := S0 + maxf(0.0, car.v * T_HEAD + car.v * dv / (2.0 * sqrt(A_MAX * B_COMF)))
		var acc := A_MAX * (1.0 - pow(car.v / maxf(v0, 0.1), 4.0))
		if gap < INF:
			acc -= A_MAX * pow(s_star / maxf(gap, 0.05), 2.0)
		acc = clampf(acc, -B_MAX, A_MAX)
		car.v = maxf(0.0, car.v + acc * dt)
		if gap < 0.3:
			car.v = 0.0
		var ds := car.v * dt
		# Front überfährt die Haltelinie ohne Freigabe → Verstoß (darf nicht vorkommen; Belegung trotzdem setzen)
		if car.seg.is_lane and car.next and not car.committed and to_line - ds <= 0.0:
			car.committed = true
			car.next.occupants.append(car)
			red_violations += 1
		car.s += ds
		car.traveled += ds
		car.stopped_for = car.stopped_for + dt if car.v < 0.1 else 0.0
		if car.stopped_for > car.max_wait:
			car.max_wait = car.stopped_for
			car.max_wait_at = "%s (%s) – %s, Abstand zur Linie %.1f m" % [car.seg.id, car.next.turn if car.seg.is_lane and car.next else car.seg.turn, car.block if car.block != "" else "Vordermann", car.seg.length - car.s - CAR_L / 2.0]
		# Abschnittswechsel
		while car.s > car.seg.length:
			car.s -= car.seg.length
			var old := car.seg
			old.cars.erase(car)
			if old.is_lane:
				var c := car.next
				if not car.committed:
					c.occupants.append(car)
				car.committed = false
				car.seg = c
			else:
				car.seg = old.to_lane
				car.next = _pick_next(car.seg)
				car.leaving = old
			car.seg.cars.append(car)
		# Heck hat die Kreuzung verlassen → Belegung aufheben
		if car.leaving and car.seg.is_lane and car.s > CAR_L / 2.0 + 0.5:
			car.leaving.occupants.erase(car)
			car.leaving = null
		car.lateral = move_toward(car.lateral, car.lateral_target, dt * 1.2)
		_place(car, dt)
	_update_lamps()


func _place(car: Car, _dt: float) -> void:
	var p := car.seg.point(car.s)
	var t := car.seg.tangent(car.s)
	var rgt := Vector2(-t.y, t.x)
	p += rgt * car.lateral
	car.pos = p
	car.dir = t
	var basis := Basis(Vector3.UP, atan2(t.x, t.y))
	var xf := Transform3D(basis, Vector3(p.x, 0.0, p.y))
	car.body.global_transform = xf
	_mm_body.set_instance_transform(car.idx, xf)
	_mm_cabin.set_instance_transform(car.idx, xf)
	_mm_wheels.set_instance_transform(car.idx, xf)
	_mm_head.set_instance_transform(car.idx, xf)
	_mm_tail.set_instance_transform(car.idx, xf)


func _physics_process(delta: float) -> void:
	if cars.is_empty():
		return
	step(delta)


## ---------------------------------------------------------------- Optik
func _vc_material(unshaded := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	m.roughness = 0.35
	m.metallic = 0.35
	if unshaded:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return m


func _offset_box(size: Vector3, center: Vector3) -> ArrayMesh:
	var bm := BoxMesh.new()
	bm.size = size
	var arrays := bm.get_mesh_arrays()
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	for i in verts.size():
		verts[i] += center
	arrays[Mesh.ARRAY_VERTEX] = verts
	var am := ArrayMesh.new()
	am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return am


func _mm(mesh: Mesh, mat: Material, shadows := true) -> MultiMesh:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = mesh
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mmi)
	return mm


## Mehrere Teile zu einem Mesh zusammenfügen (je Teil: Mesh + Transformation)
func _merge(parts: Array) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for p in parts:
		st.append_from(p[0], 0, p[1])
	return st.commit()


func _bx(size: Vector3) -> BoxMesh:
	var bm := BoxMesh.new()
	bm.size = size
	return bm


## Nachtstärke 0..1: Scheinwerfer und Rückleuchten der KI-Fahrzeuge
func set_night(n: float) -> void:
	if _head_mat:
		_head_mat.emission_energy_multiplier = lerpf(0.2, 5.0, n)
		_tail_mat.emission_energy_multiplier = lerpf(0.3, 3.0, n)


func _build_visuals() -> void:
	# Fahrzeuge (Phase 10): Karosserie mit Motorhaube und Dach (Farbe je Fahrzeug), Glasband, Räder, Lichter;
	# Front = lokal +Z. Je Teil ein MultiMesh → wenige Draw Calls, unabhängig von der Anzahl.
	var body := _merge([
		[_bx(Vector3(CAR_W, 0.5, CAR_L)), Transform3D(Basis(), Vector3(0, 0.6, 0))],
		[_bx(Vector3(CAR_W - 0.24, 0.07, 1.95)), Transform3D(Basis(), Vector3(0, 1.38, -0.3))],
		[_bx(Vector3(0.08, 0.5, 0.08)), Transform3D(Basis(), Vector3(CAR_W / 2.0 - 0.14, 1.1, 0.62))],
		[_bx(Vector3(0.08, 0.5, 0.08)), Transform3D(Basis(), Vector3(-CAR_W / 2.0 + 0.14, 1.1, 0.62))],
	])
	_mm_body = _mm(body, _vc_material())
	var glass_mat := StandardMaterial3D.new()
	glass_mat.albedo_color = Color("1b2631")
	glass_mat.roughness = 0.05
	glass_mat.metallic = 0.5
	glass_mat.vertex_color_use_as_albedo = false
	_mm_cabin = _mm(_merge([[_bx(Vector3(CAR_W - 0.2, 0.5, 2.05)), Transform3D(Basis(), Vector3(0, 1.1, -0.3))]]), glass_mat)
	var wheel := CylinderMesh.new()
	wheel.top_radius = 0.31
	wheel.bottom_radius = 0.31
	wheel.height = 0.22
	wheel.radial_segments = 12
	var wparts := []
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			wparts.append([wheel, Transform3D(Basis(Vector3.FORWARD, PI / 2.0), Vector3(sx * (CAR_W / 2.0 - 0.1), 0.31, sz * (CAR_L / 2.0 - 0.75)))])
	var tire := StandardMaterial3D.new()
	tire.albedo_color = Color("16181b")
	tire.roughness = 0.85
	_mm_wheels = _mm(_merge(wparts), tire)
	_head_mat = StandardMaterial3D.new()
	_head_mat.albedo_color = Color("fff6d8")
	_head_mat.emission_enabled = true
	_head_mat.emission = Color("fff2c0")
	_tail_mat = StandardMaterial3D.new()
	_tail_mat.albedo_color = Color("8f1d17")
	_tail_mat.emission_enabled = true
	_tail_mat.emission = Color("ff2a1a")
	var hl := []
	var tl := []
	for sx in [-1.0, 1.0]:
		hl.append([_bx(Vector3(0.32, 0.12, 0.04)), Transform3D(Basis(), Vector3(sx * (CAR_W / 2.0 - 0.28), 0.72, CAR_L / 2.0 + 0.01))])
		tl.append([_bx(Vector3(0.28, 0.12, 0.04)), Transform3D(Basis(), Vector3(sx * (CAR_W / 2.0 - 0.24), 0.74, -CAR_L / 2.0 - 0.01))])
	_mm_head = _mm(_merge(hl), _head_mat, false)
	_mm_tail = _mm(_merge(tl), _tail_mat, false)
	set_night(0.0)
	# Ampeln: Mast + Gehäuse (statisch), Lichter (Farbe je Phase)
	var pole_t: Array[Transform3D] = []
	var box_t: Array[Transform3D] = []
	var lamp_t: Array[Transform3D] = []
	for node in signals.keys():
		for h in signals[node].heads:
			var face := Vector3(h.dirX, 0, h.dirZ)
			var basis := Basis(Vector3.UP, atan2(face.x, face.z))
			var base := Vector3(h.x, 0, h.z)
			pole_t.append(Transform3D(Basis(), base + Vector3(0, 1.6, 0)))
			box_t.append(Transform3D(basis, base + Vector3(0, 3.55, 0)))
			_lamp_index.append([node, str(h.axis), lamp_t.size()])
			for k in 3:
				lamp_t.append(Transform3D(basis, base + Vector3(0, 3.9 - k * 0.33, 0) + face * 0.13))
	var pole := CylinderMesh.new()
	pole.top_radius = 0.07
	pole.bottom_radius = 0.07
	pole.height = 3.2
	pole.radial_segments = 6
	var housing := BoxMesh.new()
	housing.size = Vector3(0.38, 1.1, 0.22)
	var lamp := CylinderMesh.new()
	lamp.top_radius = 0.12
	lamp.bottom_radius = 0.12
	lamp.height = 0.04
	lamp.radial_segments = 10
	var lamp_mesh := ArrayMesh.new()
	var la := lamp.get_mesh_arrays()
	var lv: PackedVector3Array = la[Mesh.ARRAY_VERTEX]
	var ln: PackedVector3Array = la[Mesh.ARRAY_NORMAL]
	for i in lv.size():
		lv[i] = Vector3(lv[i].x, lv[i].z, lv[i].y)   # Scheibe zur Straße drehen (Achse Y → Z)
		ln[i] = Vector3(ln[i].x, ln[i].z, ln[i].y)
	la[Mesh.ARRAY_VERTEX] = lv
	la[Mesh.ARRAY_NORMAL] = ln
	lamp_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, la)
	var metal := StandardMaterial3D.new()
	metal.albedo_color = Color("3b4048")
	metal.roughness = 0.5
	for pair in [[pole, pole_t], [housing, box_t]]:
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = pair[0]
		mm.instance_count = (pair[1] as Array).size()
		for i in mm.instance_count:
			mm.set_instance_transform(i, pair[1][i])
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.material_override = metal
		add_child(mmi)
	_mm_lamps = _mm(lamp_mesh, _vc_material(true), false)
	_mm_lamps.instance_count = lamp_t.size()
	for i in lamp_t.size():
		_mm_lamps.set_instance_transform(i, lamp_t[i])
	_update_lamps(true)


const LAMP_ON := [Color(1.0, 0.12, 0.08), Color(1.0, 0.72, 0.05), Color(0.15, 1.0, 0.4)]
const LAMP_OFF := [Color(0.22, 0.05, 0.04), Color(0.22, 0.17, 0.03), Color(0.04, 0.2, 0.08)]


func _update_lamps(force := false) -> void:
	for entry in _lamp_index:
		var st := signal_state(entry[0], entry[1])
		var key := "%s%s" % [entry[0], entry[1]]
		if not force and _last_states.get(key, "") == st:
			continue
		_last_states[key] = st
		var on := 0 if st == "red" else (1 if st == "yellow" else 2)
		for k in 3:
			_mm_lamps.set_instance_color(entry[2] + k, LAMP_ON[k] if k == on else LAMP_OFF[k])


## ---------------------------------------------------------------- Prüfung
## Überlappen sich zwei Fahrzeuge? (orientierte Rechtecke, Trennachsensatz)
static func overlap(a_pos: Vector2, a_dir: Vector2, b_pos: Vector2, b_dir: Vector2, margin := 0.0) -> bool:
	if a_pos.distance_to(b_pos) > CAR_L + margin:
		return false
	var axes := [a_dir, Vector2(-a_dir.y, a_dir.x), b_dir, Vector2(-b_dir.y, b_dir.x)]
	var half := Vector2(CAR_W / 2.0 + margin / 2.0, CAR_L / 2.0 + margin / 2.0)
	for ax in axes:
		var pa := _project(a_pos, a_dir, half, ax)
		var pb := _project(b_pos, b_dir, half, ax)
		if pa.y < pb.x or pb.y < pa.x:
			return false
	return true


static func _project(c: Vector2, dir: Vector2, half: Vector2, ax: Vector2) -> Vector2:
	var rgt := Vector2(-dir.y, dir.x)
	var r := absf(rgt.dot(ax)) * half.x + absf(dir.dot(ax)) * half.y
	var m := c.dot(ax)
	return Vector2(m - r, m + r)
