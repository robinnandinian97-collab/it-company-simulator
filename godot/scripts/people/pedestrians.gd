class_name Pedestrians
extends Node3D
## Passanten (G8) – Port von buildPedestrians (src/world/rooms/pedestrians.ts):
##  - gemeinsame, abwechslungsreiche Bevölkerung auf den Gehwegen der ganzen Stadt; jede Figur mit eigenem Aussehen
##    (aus people.json, exakt wie im Hauptspiel erzeugt) – von Geschäftsleuten über Studierende, Touristen,
##    Handwerker, Kuriere, Rentner bis zur Polizeistreife und Joggenden,
##  - Pausen nur an ruhigen Stellen: telefonieren, aufs Handy/die Uhr schauen, sich umsehen, Schaufenster betrachten;
##    Gespräche, wenn sich zwei begegnen; am Zebrastreifen links/rechts schauen; Spielfigur in der Nähe ansehen,
##  - feste Figuren auf Bänken (Obdachloser mit Kaffeebecher, Senior, Einkäuferin), nicht vor der Firma,
##  - Kollision für die Spielfigur, Schatten nur in der Nähe, Skelett-Animation in der Ferne seltener,
##    Neuverteilung um die Spielfigur (außer Sicht).
## Anzahl = Grafikoption „Passanten“ (0/8/12/16/22).

const QUIET_ROLES := ["jogger", "polizist", "lieferant", "kurier"]

class Walker:
	var role := ""
	var human: Human
	var agent: CrowdSim.Agent
	var body: AnimatableBody3D
	var rng := RandomNumberGenerator.new()
	var pause_in := 10.0
	var activity := {}
	var partner: Walker = null
	var talk_first := false
	var chat_cooldown := 10.0
	var anim_acc := 0.0
	var anim_tick := 0

class Sitter:
	var human: Human
	var pos := Vector2.ZERO
	var yaw := 0.0
	var action := ""
	var expression := "neutral"

var sim: CrowdSim
var walkers: Array[Walker] = []
var sitters: Array[Sitter] = []
var count := -1
var wanted := 12
var far := 95.0
## Spielfigur: Lage und ob sie draußen ist (null = keine)
var player_provider: Callable = func() -> Variant: return null
## Fahrzeuge für die Zebrastreifen: [{pos: Vector2, dir: Vector2}]
var cars_provider: Callable = func() -> Array: return []
var clock := 0.0
var _placed_for := Vector2(INF, INF)
var _data: Dictionary
var _road_w := 8.0
var _streets_x: Array = []
var _streets_z: Array = []
var _bounds := {}
var _extra := 0


func setup(world_data: Dictionary, n: int) -> void:
	name = "Passanten"
	_data = Human.people_data().get("crowd", {})
	var city: Dictionary = world_data.get("city", {})
	_road_w = float(city.get("roadWidth", 8.0))
	_streets_x = city.get("streetsX", [])
	_streets_z = city.get("streetsZ", [])
	_bounds = city.get("bounds", {})
	far = float(_data.get("far", 95.0))
	sim = CrowdSim.new(_data, _road_w)
	wanted = n
	_place_sitters()


## Höhe des Bodens: Gehweg 6 cm, Fahrbahn 2 cm (wie world_builder)
func ground(x: float, z: float) -> float:
	var hw := _road_w / 2.0
	for s in _streets_x:
		if absf(x - float(s.x)) < hw and z > float(_bounds.get("minZ", -INF)) - hw and z < float(_bounds.get("maxZ", INF)) + hw:
			return 0.02
	for s in _streets_z:
		if absf(z - float(s.z)) < hw and x > float(_bounds.get("minX", -INF)) - hw and x < float(_bounds.get("maxX", INF)) + hw:
			return 0.02
	return 0.06


func set_count(n: int) -> void:
	wanted = n


func _spawn_walker(i: int, px: float, pz: float, role_override := "") -> Walker:
	var list: Array = _data.get("walkers", [])
	if list.is_empty():
		return null
	var entry: Dictionary = list[i % list.size()]
	var role: String = role_override if role_override != "" else str(entry.role)
	var desired := float(entry.desired)
	var agent := sim.spawn(px, pz, desired, role == "jogger", 6.0, 75.0)
	if agent == null:
		return null
	var w := Walker.new()
	w.role = role
	w.agent = agent
	w.rng.seed = int(entry.seed) + i * 7919
	w.human = Human.create(entry.look, int(entry.seed))
	add_child(w.human)
	w.human.position = Vector3(agent.x, ground(agent.x, agent.z), agent.z)
	w.human.rotation.y = agent.yaw
	if role == "lieferant" or role == "kurier":
		w.human.carry_box(true)
	w.pause_in = 6.0 + w.rng.randf() * 20.0
	w.chat_cooldown = 10.0 + w.rng.randf() * 10.0
	w.body = AnimatableBody3D.new()
	w.body.sync_to_physics = false
	var cs := CollisionShape3D.new()
	var cap := CylinderShape3D.new()
	cap.radius = 0.22
	cap.height = 1.7
	cs.shape = cap
	cs.position.y = 0.85
	w.body.add_child(cs)
	w.body.add_to_group("pedestrian")
	add_child(w.body)
	return w


func _rebuild(n: int, px: float, pz: float) -> void:
	for w in walkers:
		w.human.queue_free()
		w.body.queue_free()
		sim.remove(w.agent)
	walkers.clear()
	for i in n:
		var w := _spawn_walker(i, px, pz)
		if w:
			walkers.append(w)
	count = n


## Zusätzliche Passanten nahe (x, z) (Entwicklerkonsole); Rückgabe: Anzahl erzeugter Figuren
func spawn_extra(n: int, x: float, z: float, role := "") -> int:
	var made := 0
	for k in n:
		var i := 1000 + _extra
		_extra += 1
		var w := _spawn_walker(i, x, z, role)
		if w == null:
			continue
		sim.relocate(w.agent, x, z, 1.5, 10.0)
		walkers.append(w)
		made += 1
	return made


func _place_sitters() -> void:
	for s in _data.get("sitters", []):
		var st := Sitter.new()
		st.human = Human.create(s.look, hash(str(s.role)))
		st.pos = Vector2(float(s.x), float(s.z))
		st.yaw = float(s.yaw)
		st.action = str(s.action) if s.action != null else ""
		st.expression = str(s.expression)
		if s.get("cup", false):
			st.human.hold_cup(true)
		add_child(st.human)
		st.human.position = Vector3(st.pos.x, ground(st.pos.x, st.pos.y), st.pos.y)
		st.human.rotation.y = st.yaw
		var body := StaticBody3D.new()
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(0.5, 1.4, 0.5)
		cs.shape = bs
		cs.position.y = 0.7
		body.add_child(cs)
		body.position = st.human.position
		add_child(body)
		sitters.append(st)


func _chatty(w: Walker) -> bool:
	return not w.role in QUIET_ROLES and w.role != "obdachloser"


func _start_pause(w: Walker) -> void:
	var a := w.agent
	if not sim.quiet_spot(a):
		return
	var r := w.rng.randf()
	var act: Dictionary
	if w.role == "polizist":
		act = {"action": "umschauen", "look": "around"}
	elif r < 0.25:
		act = {"action": "telefonieren", "talking": true}
	elif r < 0.45:
		act = {"action": "handy"}
	elif r < 0.6:
		act = {"action": "", "look": "shop"}
	elif r < 0.72:
		act = {"action": "uhr"}
	elif r < 0.85:
		act = {"action": "umschauen", "look": "around"}
	else:
		act = {"action": "taschen" if w.role == "streetwear" or w.role == "jugendlicher" else "verschraenkt"}
	w.activity = act
	a.state = "idle"
	a.timer = 8.0 + w.rng.randf() * 6.0 if act.action == "telefonieren" else 3.0 + w.rng.randf() * 5.0


func _update_walker(w: Walker, dt: float, p: Vector3) -> void:
	var a := w.agent
	var g := w.human
	w.chat_cooldown = maxf(0.0, w.chat_cooldown - dt)
	if a.state == "walk":
		if not w.activity.is_empty() and w.partner == null:
			w.activity = {}
		w.pause_in -= dt
		if w.pause_in <= 0.0 and not w.role in ["jogger", "lieferant", "kurier"]:
			w.pause_in = 18.0 + w.rng.randf() * 30.0
			_start_pause(w)
	if a.state != "idle" and w.partner != null:
		w.partner = null
		w.activity = {}
	# Lage und Blick; Bordstein weich hinauf/hinab
	var gy := ground(a.x, a.z)
	var y := gy if absf(g.position.y - gy) > 0.3 else g.position.y + (gy - g.position.y) * minf(1.0, dt * 12.0)
	g.position = Vector3(a.x, y, a.z)
	var yaw := a.yaw
	var look := 0.0
	var motion := ("rennen" if w.role == "jogger" and a.speed > 1.9 else "gehen") if a.speed > 0.18 else "stehen"
	var action := ""
	var expression := "neutral"
	var talking := false
	if a.state == "idle" and not w.activity.is_empty():
		action = str(w.activity.get("action", ""))
		talking = bool(w.activity.get("talking", false))
		if w.activity.get("look", "") == "shop":
			yaw = a.yaw + (PI / 2.0 if sin(clock * 0.1 + w.human.seed_value) > 0.0 else -PI / 2.0) * 0.9
		if w.partner != null:
			var q := w.partner.agent
			yaw = atan2(-(q.x - a.x), -(q.z - a.z))
			var turn := int(floor(clock / 2.6)) % 2 == 0
			talking = turn == w.talk_first
			action = "sprechen" if talking else ""
			expression = "gluecklich" if (int(floor(clock / 5.0)) + (0 if w.talk_first else 1)) % 3 == 0 else "neutral"
	elif w.role == "lieferant" or w.role == "kurier":
		action = "tragen"
	if a.state == "wait" and action == "":
		action = "umschauen"
	if w.role == "jogger" and motion == "rennen":
		expression = "gluecklich"
	var dxp := p.x - a.x
	var dzp := p.z - a.z
	var dp := sqrt(dxp * dxp + dzp * dzp)
	if dp < 4.0:
		look = atan2(-dxp, -dzp) - g.rotation.y
	if a.yielding:
		motion = "stehen"
		if w.role == "jogger":
			expression = "ueberrascht"
	var d := wrapf(yaw - g.rotation.y, -PI, PI)
	g.rotation.y += d * minf(1.0, dt * (8.0 if a.state == "walk" else 4.0))
	g.speed = maxf(a.speed, 0.4)
	g.set_motion(motion, action)
	g.expression = expression
	g.talking = talking
	g.look_yaw = wrapf(look, -PI, PI)
	# Skelett-Animation: nah jedes Bild, ab 25 m jedes zweite, ab 45 m jedes dritte, ab 70 m jedes vierte
	w.anim_acc += dt
	w.anim_tick += 1
	var every := 4 if dp > 70.0 else (3 if dp > 45.0 else (2 if dp > 25.0 else 1))
	if w.anim_tick % every == 0:
		g.update(w.anim_acc)
		w.anim_acc = 0.0
	w.body.position = Vector3(a.x, y, a.z)
	g.set_shadows(dp < 32.0)


## Begegnungen: zwei gesprächige Passanten in Gegenrichtung bleiben manchmal für ein Gespräch stehen
func _meetings() -> void:
	for i in walkers.size():
		for j in range(i + 1, walkers.size()):
			var a := walkers[i]
			var b := walkers[j]
			if a.agent.state != "walk" or b.agent.state != "walk" or a.chat_cooldown > 0.0 or b.chat_cooldown > 0.0 or not _chatty(a) or not _chatty(b):
				continue
			var d := Vector2(a.agent.x - b.agent.x, a.agent.z - b.agent.z).length()
			if d > 1.6 or d < 0.6:
				continue
			if a.agent.vx * b.agent.vx + a.agent.vz * b.agent.vz > -0.3:
				continue
			if not sim.quiet_spot(a.agent) or not sim.quiet_spot(b.agent):
				continue
			a.chat_cooldown = 40.0 + a.rng.randf() * 30.0
			b.chat_cooldown = a.chat_cooldown
			if a.rng.randf() > 0.45:
				continue
			var t := 7.0 + a.rng.randf() * 6.0
			for pair: Array in [[a, b, true], [b, a, false]]:
				var w: Walker = pair[0]
				w.partner = pair[1]
				w.talk_first = pair[2]
				w.activity = {"action": "sprechen", "talking": true}
				w.agent.state = "idle"
				w.agent.timer = t


func _process(delta: float) -> void:
	if sim == null:
		return
	clock += delta
	var info: Variant = player_provider.call()
	if info == null:
		return
	var p: Vector3 = info.pos
	var outside: bool = info.outside
	visible = bool(info.get("visible", true))
	if wanted != count:
		_rebuild(wanted, p.x, p.z)
	if not visible:
		for w in walkers:
			w.body.position.y = -50.0
		return
	if _placed_for.x == INF or Vector2(p.x - _placed_for.x, p.z - _placed_for.y).length() > 150.0:
		for w in walkers:
			sim.relocate(w.agent, p.x, p.z, 8.0, 70.0)
	_placed_for = Vector2(p.x, p.z)
	for w in walkers:
		if Vector2(w.agent.x - p.x, w.agent.z - p.z).length() > far:
			sim.relocate(w.agent, p.x, p.z, 45.0, 85.0)
	var step := minf(delta, 0.1)
	sim.step(step, Vector2(p.x, p.z) if outside else null, cars_provider.call())
	_meetings()
	for w in walkers:
		_update_walker(w, step, p)
	for s in sitters:
		var dxp := p.x - s.pos.x
		var dzp := p.z - s.pos.y
		var d := sqrt(dxp * dxp + dzp * dzp)
		if d > 60.0:
			continue
		var h := s.human
		h.set_motion("sitzen", s.action)
		h.expression = "neutral" if d < 4.0 else s.expression
		h.look_yaw = wrapf(atan2(-dxp, -dzp) - s.yaw, -PI, PI) if d < 5.0 else 0.0
		h.update(step)
		h.set_shadows(d < 32.0)
