class_name CrowdSim
extends RefCounted
## Passanten-Navigation (G8) – Port von CrowdSim (src/world/crowd.ts), Daten aus people.json:
##  - Gehweg-Graph (Eckpunkte je Kreuzung, Kanten entlang der Gehwege und über die Zebrastreifen), Wege per Dijkstra,
##  - Rechtsgehen mit eigener Spur je Passant, weiches Beschleunigen/Drehen,
##  - Ausweichen: andere Passanten (Trennung + nach rechts bei Gegenverkehr), Spielfigur (warten bzw. seitlich vorbei),
##    Hindernisse (Abstoßung + Gleiten entlang der Kante), harte Kollisionsauflösung,
##  - Zebrastreifen: warten, bis kein Fahrzeug naht; beim Überqueren Hindernis für den Verkehr,
##  - Festsitzen: 1. Ausweichschritt + Spurwechsel, 2. neuer Weg, 3. Umsetzen auf einen freien Gehweg,
##  - vor dem Firmengelände höchstens zwei Passanten gleichzeitig, dort bleibt niemand stehen.

const LANE_MAX := 0.45
const CROSS_MAX := 1.1

class Agent:
	var id := 0
	var x := 0.0
	var z := 0.0
	var vx := 0.0
	var vz := 0.0
	## Blickrichtung (Drehung um Y, Blick −Z bei 0)
	var yaw := 0.0
	var desired := 1.2
	var speed := 0.0
	var lane := 0.0
	var from := 0
	var path: Array[int] = []
	var goal := 0
	var state := "walk"      ## walk | wait | idle
	var timer := 0.0
	var side := Vector3.ZERO  ## x, z, Restzeit
	var best := INF
	var no_progress := 0.0
	var level := 0
	var yielding := false
	var crossing := false
	var roamer := false

var nodes: Array = []          ## {x, z, e: [[to, len, crossing], …]}
var agents: Array[Agent] = []
var stats := {"sidesteps": 0, "replans": 0, "relocations": 0}
var rects: Array[Vector4] = [] ## minX, minZ, maxX, maxZ
var front := Vector4.ZERO      ## Bereich vor dem Firmengelände
var agent_r := 0.28
var half_road := 4.0
var rng := RandomNumberGenerator.new()
var _grid := {}
var _edges: Array = []         ## [a, b, len, crossing] (a < b, keine Zebrastreifen extra)
var _next_id := 1
const CELL := 8.0


func _init(crowd: Dictionary, road_width: float, seed_in := 20261120) -> void:
	rng.seed = seed_in
	nodes = crowd.get("nodes", [])
	agent_r = float(crowd.get("agentR", 0.28))
	half_road = road_width / 2.0
	var f: Dictionary = crowd.get("companyFront", {})
	front = Vector4(float(f.get("minX", 0)), float(f.get("minZ", 0)), float(f.get("maxX", 0)), float(f.get("maxZ", 0)))
	for r in crowd.get("obstacles", []):
		rects.append(Vector4(r[0], r[1], r[2], r[3]))
	for i in rects.size():
		var r := rects[i]
		for gx in range(floori(r.x / CELL), floori(r.z / CELL) + 1):
			for gz in range(floori(r.y / CELL), floori(r.w / CELL) + 1):
				var k := Vector2i(gx, gz)
				if not _grid.has(k):
					_grid[k] = PackedInt32Array()
				var l: PackedInt32Array = _grid[k]
				l.append(i)
				_grid[k] = l
	for a in nodes.size():
		for e in nodes[a].e:
			if a < int(e[0]):
				_edges.append([a, int(e[0]), float(e[1]), int(e[2]) == 1])


func _in_rect(r: Vector4, x: float, z: float, pad := 0.0) -> bool:
	return x >= r.x - pad and x <= r.z + pad and z >= r.y - pad and z <= r.w + pad


func near(x: float, z: float, r: float) -> PackedInt32Array:
	var out := PackedInt32Array()
	for gx in range(floori((x - r) / CELL), floori((x + r) / CELL) + 1):
		for gz in range(floori((z - r) / CELL), floori((z + r) / CELL) + 1):
			var l: Variant = _grid.get(Vector2i(gx, gz))
			if l != null:
				for i in l:
					if not out.has(i):
						out.append(i)
	return out


## Abstand Punkt → Rechteck: (d, nx, nz); d < 0 innen
func closest(r: Vector4, x: float, z: float) -> Vector3:
	var qx := clampf(x, r.x, r.z)
	var qz := clampf(z, r.y, r.w)
	var dx := x - qx
	var dz := z - qz
	var d := sqrt(dx * dx + dz * dz)
	if d > 1e-6:
		return Vector3(d, dx / d, dz / d)
	var l := x - r.x
	var rr := r.z - x
	var b := z - r.y
	var f := r.w - z
	var m := minf(minf(l, rr), minf(b, f))
	if m == l:
		return Vector3(-l, -1, 0)
	if m == rr:
		return Vector3(-rr, 1, 0)
	if m == b:
		return Vector3(-b, 0, -1)
	return Vector3(-f, 0, 1)


func blocked(x: float, z: float, r: float) -> bool:
	for i in near(x, z, r + 0.5):
		if closest(rects[i], x, z).x < r:
			return true
	return false


## Kürzester Weg (Dijkstra) – Knotenfolge ohne den Start
func walk_path(from: int, to: int) -> Array[int]:
	var out: Array[int] = []
	if from == to:
		return out
	var n := nodes.size()
	var dist := PackedFloat64Array()
	dist.resize(n)
	dist.fill(INF)
	var prev := PackedInt32Array()
	prev.resize(n)
	prev.fill(-1)
	var done := PackedByteArray()
	done.resize(n)
	dist[from] = 0.0
	while true:
		var u := -1
		var best := INF
		for i in n:
			if done[i] == 0 and dist[i] < best:
				best = dist[i]
				u = i
		if u < 0 or u == to:
			break
		done[u] = 1
		for e in nodes[u].e:
			var d := dist[u] + float(e[1]) + (6.0 if int(e[2]) == 1 else 0.0)
			if d < dist[int(e[0])]:
				dist[int(e[0])] = d
				prev[int(e[0])] = u
	if prev[to] < 0:
		return out
	var k := to
	while k != from:
		out.push_front(k)
		k = prev[k]
	return out


func _nx(i: int) -> float:
	return float(nodes[i].x)


func _nz(i: int) -> float:
	return float(nodes[i].z)


## Freie Stelle auf einem Gehweg im Abstand minD…maxD um (px, pz)
func find_spot(px: float, pz: float, min_d: float, max_d: float, spacing := 6.0) -> Dictionary:
	var near_edges: Array = []
	for e in _edges:
		if e[3]:
			continue
		var ax := _nx(e[0])
		var az := _nz(e[0])
		var bx := _nx(e[1])
		var bz := _nz(e[1])
		var dx := maxf(maxf(minf(ax, bx) - px, 0.0), px - maxf(ax, bx))
		var dz := maxf(maxf(minf(az, bz) - pz, 0.0), pz - maxf(az, bz))
		if sqrt(dx * dx + dz * dz) <= max_d:
			near_edges.append(e)
	if near_edges.is_empty():
		return {}
	for k in 80:
		var e: Array = near_edges[rng.randi() % near_edges.size()]
		var t := 0.08 + rng.randf() * 0.84
		var x := _nx(e[0]) + (_nx(e[1]) - _nx(e[0])) * t
		var z := _nz(e[0]) + (_nz(e[1]) - _nz(e[0])) * t
		var d := Vector2(x - px, z - pz).length()
		if d < min_d or d > max_d:
			continue
		if _in_rect(front, x, z, 4.0):
			continue
		var close := false
		for o in agents:
			if Vector2(o.x - x, o.z - z).length() < spacing:
				close = true
				break
		if close or blocked(x, z, agent_r + 0.05):
			continue
		return {"x": x, "z": z, "a": int(e[0]), "b": int(e[1])}
	return {}


func spawn(px: float, pz: float, desired: float, roamer := false, min_d := 8.0, max_d := 70.0) -> Agent:
	var spot := find_spot(px, pz, min_d, max_d)
	if spot.is_empty():
		spot = find_spot(px, pz, 4.0, 140.0, 3.0)
	if spot.is_empty():
		return null
	var dir_b := rng.randf() < 0.5
	var a := Agent.new()
	a.id = _next_id
	_next_id += 1
	a.x = spot.x
	a.z = spot.z
	a.desired = desired
	a.lane = (rng.randf() - 0.5) * 2.0 * LANE_MAX * 0.8
	a.from = spot.a if dir_b else spot.b
	a.path = [spot.b if dir_b else spot.a]
	a.goal = a.path[0]
	a.roamer = roamer
	agents.append(a)
	new_goal(a)
	var n := a.path[0] if not a.path.is_empty() else a.from
	a.yaw = atan2(-(_nx(n) - a.x), -(_nz(n) - a.z))
	return a


func remove(a: Agent) -> void:
	agents.erase(a)


func relocate(a: Agent, px: float, pz: float, min_d := 40.0, max_d := 85.0) -> bool:
	var i := agents.find(a)
	if i >= 0:
		agents.remove_at(i)
	var spot := find_spot(px, pz, min_d, max_d)
	if spot.is_empty():
		spot = find_spot(px, pz, 20.0, 140.0, 3.0)
	if i >= 0:
		agents.insert(i, a)
	if spot.is_empty():
		return false
	a.x = spot.x
	a.z = spot.z
	a.vx = 0.0
	a.vz = 0.0
	a.speed = 0.0
	a.from = spot.a
	a.path = [spot.b]
	a.state = "walk"
	a.side = Vector3.ZERO
	a.level = 0
	a.no_progress = 0.0
	a.best = INF
	a.crossing = false
	new_goal(a)
	stats.relocations += 1
	return true


## Neues Ziel: anderer Knoten in 40–260 m (Joggende 120–420 m), nicht am Firmengelände
func new_goal(a: Agent) -> void:
	var start: int = a.path[0] if not a.path.is_empty() else a.from
	var goal := -1
	for k in 30:
		var n := rng.randi() % nodes.size()
		var d := Vector2(_nx(n) - _nx(start), _nz(n) - _nz(start)).length()
		if n == start or d < (120.0 if a.roamer else 40.0) or d > (420.0 if a.roamer else 260.0):
			continue
		if _in_rect(front, _nx(n), _nz(n), 2.0):
			continue
		goal = n
		break
	if goal < 0:
		var es: Array = nodes[start].e
		goal = int(es[rng.randi() % es.size()][0])
	a.goal = goal
	var rest := walk_path(start, goal)
	if not a.path.is_empty():
		var first: int = a.path[0]
		a.path = [first]
		a.path.append_array(rest)
	else:
		a.path = rest
	if a.path.is_empty():
		a.path = [goal]
	a.best = INF


func company_front_count() -> int:
	var n := 0
	for a in agents:
		if _in_rect(front, a.x, a.z):
			n += 1
	return n


## Passanten auf der Fahrbahn (Zebrastreifen) – Hindernisse für den Verkehr
func crossing_obstacles() -> Array:
	var out: Array = []
	for a in agents:
		if a.crossing:
			out.append({"pos": Vector2(a.x, a.z), "r": 0.6})
	return out


func _edge_crossing(a: int, b: int) -> bool:
	for e in nodes[a].e:
		if int(e[0]) == b:
			return int(e[2]) == 1
	return false


## Zielpunkt des Abschnitts mit Spurversatz: x, z, dx, dz, crossing (0/1)
func target(a: Agent) -> Array:
	var ax := _nx(a.from)
	var az := _nz(a.from)
	var b: int = a.path[0]
	var dx := _nx(b) - ax
	var dz := _nz(b) - az
	var l := maxf(sqrt(dx * dx + dz * dz), 1e-6)
	dx /= l
	dz /= l
	var lane := clampf(a.lane + 0.18, -LANE_MAX, LANE_MAX)
	return [_nx(b) - dz * lane, _nz(b) + dx * lane, dx, dz, _edge_crossing(a.from, b)]


## Querabstand (rechts positiv) und Weg entlang des Abschnitts
func lateral(a: Agent) -> Vector2:
	var ax := _nx(a.from)
	var az := _nz(a.from)
	var b: int = a.path[0]
	var dx := _nx(b) - ax
	var dz := _nz(b) - az
	var l := maxf(sqrt(dx * dx + dz * dz), 1e-6)
	var rx := a.x - ax
	var rz := a.z - az
	return Vector2((rx * -dz + rz * dx) / l, (rx * dx + rz * dz) / l)


func _cars_near(a: Agent, cars: Array) -> bool:
	if cars.is_empty():
		return false
	var b: int = a.path[0]
	var mx := (_nx(a.from) + _nx(b)) / 2.0
	var mz := (_nz(a.from) + _nz(b)) / 2.0
	var gx := _nx(b) - _nx(a.from)
	var gz := _nz(b) - _nz(a.from)
	var along_x := absf(gx) <= absf(gz)   # Straßenachse x, wenn quer in z gegangen wird
	for c: Dictionary in cars:
		var cp: Vector2 = c.pos
		var cd: Vector2 = c.dir
		var d_along := (cp.x - mx) if along_x else (cp.y - mz)
		var d_across := (cp.y - mz) if along_x else (cp.x - mx)
		if absf(d_across) > half_road + 0.5:
			continue
		if absf(d_along) < 3.5:
			return true
		var v := cd.x if along_x else cd.y
		if absf(d_along) < 22.0 and signf(v) == -signf(d_along):
			return true
	return false


func _passes_front(a: int, b: int) -> bool:
	for k in 9:
		var t := k / 8.0
		if _in_rect(front, _nx(a) + (_nx(b) - _nx(a)) * t, _nz(a) + (_nz(b) - _nz(a)) * t):
			return true
	return false


func _front_traffic(except: Agent) -> int:
	var n := 0
	for o in agents:
		if o != except and not o.path.is_empty() and _passes_front(o.from, o.path[0]):
			n += 1
	return n


## Ein Simulationsschritt. player: Vector2 oder null; cars: [{pos: Vector2, dir: Vector2}]
func step(dt: float, player: Variant, cars: Array) -> void:
	for a in agents:
		if a.path.is_empty():
			new_goal(a)
		var T := target(a)
		var tx: float = T[0]
		var tz: float = T[1]
		var tdx: float = T[2]
		var tdz: float = T[3]
		var t_cross: bool = T[4]
		var d_t := Vector2(tx - a.x, tz - a.z).length()
		if d_t < 0.7 and a.state != "idle":
			a.from = a.path.pop_front()
			a.crossing = false
			a.best = INF
			a.no_progress = 0.0
			if a.path.is_empty():
				new_goal(a)
			if _passes_front(a.from, a.path[0]) and _front_traffic(a) >= 2:
				var alt: Array = []
				for e in nodes[a.from].e:
					if not _passes_front(a.from, int(e[0])):
						alt.append(int(e[0]))
				if not alt.is_empty():
					a.path = [alt[rng.randi() % alt.size()]]
					new_goal(a)
			continue
		# Zebrastreifen: am Bordstein warten, bis die Fahrbahn frei ist
		if t_cross and not a.crossing:
			var lat := lateral(a)
			if lat.y > 0.3 and lat.y < 1.4:
				if _cars_near(a, cars):
					a.state = "wait"
					a.timer = 0.5
				else:
					a.crossing = true
					if a.state == "wait":
						a.state = "walk"
		if a.state == "wait" and t_cross and not a.crossing:
			a.timer -= dt
			if a.timer <= 0.0:
				a.state = "walk"
			_brake(a, dt)
			_resolve(a)
			a.best = INF
			a.no_progress = 0.0
			continue
		if a.state == "idle":
			a.timer -= dt
			if a.timer <= 0.0 or _in_rect(front, a.x, a.z):
				a.state = "walk"
			_brake(a, dt)
			_resolve(a)
			a.best = INF
			a.no_progress = 0.0
			continue
		# -------- Wunschrichtung
		var wx := tx - a.x
		var wz := tz - a.z
		var wl := maxf(sqrt(wx * wx + wz * wz), 1e-6)
		wx /= wl
		wz /= wl
		var want := a.desired
		var lat2 := lateral(a).x
		var max_lat := CROSS_MAX if t_cross else LANE_MAX + 0.1
		if absf(lat2) > max_lat:
			var k := (absf(lat2) - max_lat) * 2.0 * -signf(lat2)
			wx += -tdz * k
			wz += tdx * k
		if a.side.z > 0.0:
			wx += a.side.x * 1.4
			wz += a.side.y * 1.4
			a.side.z -= dt
		# -------- andere Passanten
		for o in agents:
			if o == a:
				continue
			var dx := a.x - o.x
			var dz := a.z - o.z
			var d := sqrt(dx * dx + dz * dz)
			if d > 2.4 or d < 1e-6:
				continue
			var ahead := -(dx * wx + dz * wz)
			if d < 1.1:
				var k2 := ((1.1 - d) / 1.1) * 2.2
				wx += (dx / d) * k2
				wz += (dz / d) * k2
			if ahead > 0.0 and ahead < 2.4:
				var lateral_o := -dx * -wz + -dz * wx
				var facing := o.vx * wx + o.vz * wz < -0.2
				if absf(lateral_o) < 0.75:
					var s := 1.0 if facing else (-1.0 if lateral_o > 0.0 else 1.0)
					var ppx := -wz * s * 0.9
					var ppz := wx * s * 0.9
					wx += ppx
					wz += ppz
					if not facing and o.speed < a.desired * 0.8:
						want = minf(want, maxf(o.speed, 0.4))
		# -------- Spielfigur
		a.yielding = false
		if player != null:
			var pp: Vector2 = player
			var dx := a.x - pp.x
			var dz := a.z - pp.y
			var d := sqrt(dx * dx + dz * dz)
			if d < 2.2:
				var ahead := -(dx * wx + dz * wz)
				var lateral_p := -dx * -wz + -dz * wx
				if ahead > 0.0 and ahead < 1.6 and absf(lateral_p) < 0.6:
					a.yielding = true
					want = minf(want, 0.25)
					var s := -1.0 if lateral_p > 0.0 else 1.0
					var ppx := -wz * s * 1.2
					var ppz := wx * s * 1.2
					wx += ppx
					wz += ppz
				if d < 0.9:
					wx += (dx / maxf(d, 1e-3)) * 1.5
					wz += (dz / maxf(d, 1e-3)) * 1.5
		# -------- Hindernisse
		for i in near(a.x, a.z, 1.6):
			var c := closest(rects[i], a.x, a.z)
			var rng_d := agent_r + 0.55
			if c.x > rng_d:
				continue
			var k3 := ((rng_d - maxf(0.0, c.x)) / rng_d) * 2.5
			wx += c.y * k3
			wz += c.z * k3
			var tgx := -c.z
			var tgz := c.y
			var s2 := 1.0 if tgx * wx + tgz * wz >= 0.0 else -1.0
			wx += tgx * s2 * k3 * 0.6
			wz += tgz * s2 * k3 * 0.6
		var l := maxf(sqrt(wx * wx + wz * wz), 1e-6)
		wx /= l
		wz /= l
		# -------- Beschleunigen/Drehen
		var tvx := wx * want
		var tvz := wz * want
		var acc := 2.2 * dt
		var dvx := tvx - a.vx
		var dvz := tvz - a.vz
		var dv := sqrt(dvx * dvx + dvz * dvz)
		if dv > acc:
			a.vx += (dvx / dv) * acc
			a.vz += (dvz / dv) * acc
		else:
			a.vx = tvx
			a.vz = tvz
		a.x += a.vx * dt
		a.z += a.vz * dt
		_resolve(a)
		a.speed = sqrt(a.vx * a.vx + a.vz * a.vz)
		if a.speed > 0.08:
			var yaw := atan2(-a.vx, -a.vz)
			var dy := wrapf(yaw - a.yaw, -PI, PI)
			a.yaw += signf(dy) * minf(absf(dy), dt * 4.5)
		# -------- Fortschritt überwachen
		var d_now := Vector2(tx - a.x, tz - a.z).length()
		if d_now < a.best - 0.25:
			a.best = d_now
			a.no_progress = 0.0
			a.level = 0
		elif not a.yielding:
			a.no_progress += dt
		if a.no_progress > 2.5:
			a.no_progress = 0.0
			a.best = d_now
			a.level += 1
			if a.level == 1:
				var s3 := 1.0 if rng.randf() < 0.5 else -1.0
				a.side = Vector3(-wz * s3, wx * s3, 1.2)
				a.lane = -a.lane
				stats.sidesteps += 1
			elif a.level == 2:
				_replan_from_nearest(a)
				stats.replans += 1
			elif player != null:
				relocate(a, (player as Vector2).x, (player as Vector2).y)
			else:
				relocate(a, a.x, a.z, 10.0, 120.0)


func _brake(a: Agent, dt: float) -> void:
	var k := maxf(0.0, 1.0 - dt * 4.0)
	a.vx *= k
	a.vz *= k
	a.speed = sqrt(a.vx * a.vx + a.vz * a.vz)
	a.x += a.vx * dt
	a.z += a.vz * dt


func _replan_from_nearest(a: Agent) -> void:
	var best := 0
	var bd := INF
	for i in nodes.size():
		var d := Vector2(_nx(i) - a.x, _nz(i) - a.z).length()
		if d < bd:
			bd = d
			best = i
	var cands: Array = nodes[best].e
	var from := best
	var fd := INF
	for e in cands:
		var id := int(e[0])
		var d := Vector2(_nx(id) - a.x, _nz(id) - a.z).length()
		if d < fd:
			fd = d
			from = id
	a.from = from
	a.path = [best]
	a.crossing = false
	a.lane = (rng.randf() - 0.5) * LANE_MAX
	new_goal(a)


func _resolve(a: Agent) -> void:
	for it in 3:
		var moved := false
		for i in near(a.x, a.z, agent_r + 0.3):
			var c := closest(rects[i], a.x, a.z)
			if c.x >= agent_r:
				continue
			var push := agent_r - c.x + 0.001
			a.x += c.y * push
			a.z += c.z * push
			moved = true
		if not moved:
			break
	for o in agents:
		if o == a:
			continue
		var dx := a.x - o.x
		var dz := a.z - o.z
		var d := sqrt(dx * dx + dz * dz)
		var mn := agent_r * 2.0
		if d >= mn:
			continue
		if d < 1e-6:
			a.x += 0.05
			continue
		var push := (mn - d) / 2.0
		a.x += (dx / d) * push
		a.z += (dz / d) * push
		o.x -= (dx / d) * push
		o.z -= (dz / d) * push


## Kürzester Abstand zu einem Hindernis (Tests)
func obstacle_clearance(a: Agent) -> float:
	var m := INF
	for i in near(a.x, a.z, 2.0):
		m = minf(m, closest(rects[i], a.x, a.z).x)
	return m


## Darf hier jemand stehen bleiben? Nicht vor Eingängen/Einfahrten/auf der Fahrbahn/an Ecken
func quiet_spot(a: Agent) -> bool:
	if a.crossing or _in_rect(front, a.x, a.z, 3.0):
		return false
	var T := target(a)
	if T[4]:
		return false
	var lat := lateral(a)
	return lat.y > 5.0 and Vector2(float(T[0]) - a.x, float(T[1]) - a.z).length() > 5.0
