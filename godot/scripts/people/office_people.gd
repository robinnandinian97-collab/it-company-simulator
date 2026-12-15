class_name OfficePeople
extends Node3D
## Personal und Besucher im Firmengebäude (G8) – nach src/world/rooms/office.ts und visitors.ts:
##  - Personal: jede/r Mitarbeiter/in sitzt am eigenen Platz (Stammbüro bzw. Mitarbeiterbüro im Anbau, Plätze aus
##    people.json); Tagesablauf aus Seed und Zeit wie `employeeActivity` (tippen, nachdenken, telefonieren – Support
##    häufiger –, müde/ärgerlich bei schlechter Laune, jubeln nach einem erledigten Ticket); Blick zur Spielfigur.
##    Wer auf Weiterbildung ist, sitzt nicht am Platz.
##  - Besucher: folgt ausschließlich dem Status des Besuchs im Kern (wartet → vor der Tür, empfang → Theke,
##    wartebereich → Sofa, sonst geht er) auf festen Wegpunkten; die Schiebetür öffnet über den Türsensor.
##    Miene aus Status und Geduld wie `visitorExpression`; Daumen hoch bei Zusage, Ärger bei Absage.
## Aussehen beider Gruppen liefert der Kern (`core.looks`, wie employeeLook/npcLook im Hauptspiel).

const SEGMENT := 9.0

## Aufruf von Kernfunktionen (world_main.core_call – in Tests ersetzbar)
var core_call: Callable
var player_provider: Callable = func() -> Vector3: return Vector3(INF, 0, INF)
var looks := {"employees": {}, "visitors": {}}
var staff := {}            ## id → {human, seed, done, cheer_until, talk_until, seat}
var visitor: Human = null
var visitor_id := ""
var _seats: Array = []
var _rec: Dictionary
var _staff_key := ""
var _clock := 0.0
var _v_node := ""
var _v_path: Array[String] = []
var _v_leaving := false
var _v_last_status := ""
var _v_gesture := ""
var _v_gesture_until := 0.0
var _loading := false


func _init() -> void:
	name = "Personal_Besucher"
	var d := Human.people_data()
	_seats = (d.get("staff", {}) as Dictionary).get("seats", [])
	_rec = d.get("reception", {})


## Spielzustand übernehmen (bei Änderungen von company/visitors)
func sync(state: Dictionary) -> void:
	var emps: Array = (state.get("company", {}) as Dictionary).get("employees", [])
	var parts: PackedStringArray = []
	for e in emps:
		parts.append("%s:%s:%s:%s:%s" % [e.get("id"), e.get("seat"), e.get("roleId"), e.get("shirt"), 1 if e.get("training") else 0])
	var key := "|".join(parts)
	var vis := _active_visit(state)
	var need_looks := false
	for e in emps:
		if not (looks.employees as Dictionary).has(str(e.id)):
			need_looks = true
	if not vis.is_empty() and not (looks.visitors as Dictionary).has(str(vis.id)):
		need_looks = true
	if need_looks and not _loading:
		_loading = true
		var r: Dictionary = await core_call.call("core.looks", [])
		_loading = false
		if r.get("ok", false) and r.value is Dictionary:
			looks = r.value
	if key != _staff_key:
		_staff_key = key
		_rebuild_staff(emps)


func _active_visit(state: Dictionary) -> Dictionary:
	for v in (state.get("visitors", {}) as Dictionary).get("list", []):
		if str(v.get("status", "")) in ["wartet", "empfang", "wartebereich"]:
			return v
	return {}


static func hash_string(s: String) -> int:
	var x := 2166136261
	for i in s.length():
		x = _imul(x ^ s.unicode_at(i), 16777619)
	return x


static func _imul(a: int, b: int) -> int:
	a &= 0xffffffff
	b &= 0xffffffff
	var lo := (a & 0xffff) * b
	var hi := ((a >> 16) * b) & 0xffff
	return (lo + (hi << 16)) & 0xffffffff


## Zufallswert 0…1 aus zwei Zahlen (wie `hash` in behaviour.ts)
static func activity_hash(a: int, b: int) -> float:
	var x := _imul(a ^ 0x5bd1e995, 0x27d4eb2d) ^ _imul(b + 0x165667b1, 0x85ebca6b)
	x &= 0xffffffff
	x ^= x >> 15
	x = _imul(x, 0xc2b2ae35)
	return float((x ^ (x >> 13)) & 0xffffffff) / 4294967296.0


## Tätigkeit am Schreibtisch – wie employeeActivity
static func employee_activity(seed: float, t: float, role: String, morale: float, cheer: bool) -> Dictionary:
	if cheer:
		return {"action": "jubeln", "expression": "gluecklich", "talking": false}
	var seg := int(floor((t + seed * 3.7) / SEGMENT))
	var r := activity_hash(int(floor(seed * 1000.0)), seg)
	var m := morale
	var phone := 0.28 if role == "support" else 0.08
	var tired := 0.22 if m < 40.0 else 0.05
	var angry := 0.12 if m < 30.0 else (0.01 if m < 60.0 else 0.0)
	var happy := 0.04 if m >= 70.0 else 0.0
	var base := "gluecklich" if m >= 75.0 else ("wuetend" if m < 25.0 else ("muede" if m < 40.0 else "neutral"))
	var acc := phone
	if r < acc:
		return {"action": "telefonieren", "expression": "gluecklich" if m >= 60.0 else "neutral", "talking": true}
	acc += tired
	if r < acc:
		return {"action": "muede", "expression": "muede", "talking": false}
	acc += angry
	if r < acc:
		return {"action": "wuetend", "expression": "wuetend", "talking": false}
	acc += happy
	if r < acc:
		return {"action": "jubeln", "expression": "gluecklich", "talking": false}
	acc += 0.14
	if r < acc:
		return {"action": "nachdenken", "expression": "neutral" if base == "gluecklich" else base, "talking": false}
	return {"action": "tippen", "expression": base, "talking": false}


func _rebuild_staff(emps: Array) -> void:
	for id in staff:
		(staff[id].human as Human).queue_free()
	staff.clear()
	for e in emps:
		if e.get("training"):
			continue
		var seat := int(e.get("seat", 0))
		if _seats.is_empty():
			continue
		var s: Array = _seats[seat] if seat < _seats.size() else _seats[0]
		var look: Dictionary = (looks.employees as Dictionary).get(str(e.id), {})
		if look.is_empty():
			look = {"figure": "m", "top": "polo", "topColor": str(e.get("shirt", "#2f5fa8")), "logo": true}
		var hs := hash_string(str(e.id))
		var h := Human.create(look, hs)
		h.name = "Mitarbeiter_%s" % str(e.id)
		h.position = Vector3(float(s[0]), 0.0, float(s[1]))
		h.rotation.y = float(s[2])
		h.set_motion("sitzen", "tippen")
		h.speed = 0.0
		add_child(h)
		h.update(0.0)
		staff[str(e.id)] = {"human": h, "seed": float(hs % 1000) / 37.0, "done": int((e.get("stats", {}) as Dictionary).get("done", 0)), "cheer_until": 0.0, "talk_until": 0.0}


## Gespräch mit einem Mitarbeiter (Interaktion): 5 s zuwenden und sprechen
func talk_to(id: String) -> void:
	if staff.has(id):
		staff[id].talk_until = _clock + 5.0


func _process(delta: float) -> void:
	_clock += delta
	var p: Vector3 = player_provider.call()
	var state: Dictionary = CoreClient.state
	var emps := {}
	for e in (state.get("company", {}) as Dictionary).get("employees", []):
		emps[str(e.id)] = e
	for id: String in staff:
		var st: Dictionary = staff[id]
		var h: Human = st.human
		var dx := p.x - h.position.x
		var dz := p.z - h.position.z
		var d2 := dx * dx + dz * dz
		if d2 > 400.0:
			continue
		var e: Dictionary = emps.get(id, {})
		var done := int((e.get("stats", {}) as Dictionary).get("done", 0))
		if done > int(st.done):
			st.cheer_until = _clock + 3.5
		st.done = done
		var talking := _clock < float(st.talk_until)
		var morale := float(e.get("morale", 60))
		var act: Dictionary
		if talking:
			act = {"action": "sprechen", "expression": "wuetend" if morale < 25.0 else "gluecklich", "talking": true}
		else:
			act = employee_activity(float(st.seed), _clock, str(e.get("roleId", "")), morale, _clock < float(st.cheer_until))
		h.set_motion("sitzen", str(act.action))
		h.expression = str(act.expression)
		h.talking = bool(act.talking)
		h.look_yaw = wrapf(atan2(-dx, -dz) - h.rotation.y, -PI, PI) if d2 < 2.4 or talking else 0.0
		h.look_pitch = 0.12 if d2 < 2.4 or talking else 0.0
		h.update(delta)
	_update_visitor(delta, state, p)


# ------------------------------------------------------------------ Besucher

func _node(n: String) -> Dictionary:
	return (_rec.get("nodes", {}) as Dictionary).get(n, {"x": 0, "z": 0, "yaw": 0})


func _route(from: String, to: String) -> Array[String]:
	var prev := {from: ""}
	var queue: Array[String] = [from]
	while not queue.is_empty():
		var n: String = queue.pop_front()
		if n == to:
			break
		for e in _rec.get("edges", []):
			var nx := ""
			if e[0] == n:
				nx = e[1]
			elif e[1] == n:
				nx = e[0]
			if nx != "" and not prev.has(nx):
				prev[nx] = n
				queue.append(nx)
	var path: Array[String] = []
	var k := to
	while prev.has(k) and k != from:
		path.push_front(k)
		k = prev[k]
	return path


static func _target_of(status: String) -> String:
	match status:
		"wartet":
			return "doorOut"
		"empfang":
			return "counter"
		"wartebereich":
			return "sofa"
	return "street"


## Miene eines Besuchers aus Status, Geduld und Besonderheit (wie visitorExpression)
static func visitor_expression(v: Dictionary, now: int) -> String:
	var status := str(v.get("status", ""))
	if status == "angenommen" or status == "termin":
		return "gluecklich"
	if status == "abgewiesen" or status == "gegangen":
		return "wuetend"
	var left := int(v.get("leaveAt", now + 60)) - now
	var special := str(v.get("special", ""))
	if left < 10:
		return "wuetend"
	if special == "eilfall":
		return "wuetend" if left < 25 else "ueberrascht"
	if special == "grossauftrag":
		return "gluecklich"
	if status == "wartebereich" and left < 30:
		return "muede"
	return "neutral"


func _spawn_visitor(v: Dictionary, at: String) -> void:
	if visitor:
		visitor.queue_free()
	var look: Dictionary = (looks.visitors as Dictionary).get(str(v.id), {})
	if look.is_empty():
		look = {"figure": "m", "top": "hemd", "topColor": "#4f81bd", "bottom": "chino", "bottomColor": "#2b3138"}
	visitor = Human.create(look, hash_string(str(v.get("customerId", "")) + str(v.id)))
	visitor.name = "Besucher"
	visitor.add_to_group("door_sensor")
	var n := _node(at)
	visitor.position = Vector3(float(n.x), 0.0, float(n.z))
	visitor.rotation.y = float(n.yaw)
	add_child(visitor)
	visitor_id = str(v.id)
	_v_node = at
	_v_path = []
	_v_leaving = false
	_v_last_status = str(v.get("status", ""))


func _despawn_visitor() -> void:
	if visitor:
		visitor.queue_free()
	visitor = null
	visitor_id = ""


func _update_visitor(dt: float, state: Dictionary, p: Vector3) -> void:
	var cur := _active_visit(state)
	if not cur.is_empty() and (visitor == null or (visitor_id != str(cur.id) and not _v_leaving)):
		if str(cur.status) == "wartet":
			_spawn_visitor(cur, "street")
			_v_path = _route("street", "doorOut")
		else:
			_spawn_visitor(cur, _target_of(str(cur.status)))
	if visitor == null:
		return
	var v: Dictionary = {}
	for x in (state.get("visitors", {}) as Dictionary).get("list", []):
		if str(x.id) == visitor_id:
			v = x
	var active := not v.is_empty() and str(v.get("status", "")) in ["wartet", "empfang", "wartebereich"]
	var goal := _target_of(str(v.status)) if active else "street"
	if not active:
		_v_leaving = true
	var final_node: String = _v_path.back() if not _v_path.is_empty() else _v_node
	if final_node != goal:
		_v_path = _route(_v_node, goal)
	var g := visitor
	var walking := false
	var speed := float(_rec.get("speed", 1.15))
	if not _v_path.is_empty():
		var n := _node(_v_path[0])
		var dx := float(n.x) - g.position.x
		var dz := float(n.z) - g.position.z
		var dist := sqrt(dx * dx + dz * dz)
		var crossing := (_v_node == "doorOut" and _v_path[0] == "doorIn") or (_v_node == "doorIn" and _v_path[0] == "doorOut")
		if crossing and not _door_open():
			pass
		elif dist < 0.05:
			_v_node = _v_path.pop_front()
		else:
			var stp := minf(dist, speed * dt)
			g.position.x += dx / dist * stp
			g.position.z += dz / dist * stp
			g.rotation.y += wrapf(atan2(-dx, -dz) - g.rotation.y, -PI, PI) * minf(1.0, dt * 10.0)
			walking = true
	else:
		g.rotation.y += wrapf(float(_node(_v_node).yaw) - g.rotation.y, -PI, PI) * minf(1.0, dt * 4.0)
		if _v_leaving and _v_node == "street":
			_despawn_visitor()
			return
	if not v.is_empty() and str(v.status) != _v_last_status:
		var st := str(v.status)
		if st == "angenommen" or st == "termin":
			_v_gesture = "daumenhoch"
			_v_gesture_until = _clock + 1.8
		elif st == "abgewiesen" or st == "gegangen":
			_v_gesture = "wuetend"
			_v_gesture_until = _clock + 2.2
		_v_last_status = st
	var time: Dictionary = state.get("time", {})
	var now := (int(time.get("day", 1)) - 1) * 1440 + int(time.get("minute", 0))
	var dpx := p.x - g.position.x
	var dpz := p.z - g.position.z
	var dp := sqrt(dpx * dpx + dpz * dpz)
	var seated := _v_path.is_empty() and _v_node == "sofa"
	g.expression = visitor_expression(v, now) if not v.is_empty() else g.expression
	g.talking = dp < 3.2 and _v_path.is_empty() and _v_node == "counter"
	g.speed = speed
	var action := _v_gesture if _clock < _v_gesture_until else ""
	if action == "" and not walking and not seated and _v_node == "doorOut":
		action = "uhr" if int(_clock / 6.0) % 3 == 1 else ""
	g.set_motion("gehen" if walking else ("sitzen" if seated else "stehen"), action)
	g.look_yaw = wrapf(atan2(-dpx, -dpz) - g.rotation.y, -PI, PI) if dp < 4.0 and not walking else 0.0
	g.update(dt)


func _door_open() -> bool:
	var dpos: Dictionary = _rec.get("door", {"x": 4.5, "z": 0})
	for d in get_tree().get_nodes_in_group("interactable"):
		if d is Door and (d as Door).kind == "sliding":
			var n := d as Door
			if Vector2(n.global_position.x - float(dpos.x), n.global_position.z - float(dpos.z)).length() < 2.0:
				return n.is_open and n._amount > 0.7
	return true
