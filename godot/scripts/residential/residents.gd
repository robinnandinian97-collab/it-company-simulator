class_name Residents
extends Node3D
## Bewohner der Wohnsiedlung (G9b) – Port von buildResidents (src/world/rooms/residents.ts):
##  - In Häusern mit geladenem Innenraum erscheinen die Bewohner als Menschen (höchstens MAX_INSIDE, die nächsten
##    zuerst) und folgen dem NPC-System des Kerns (core.residents): schlafen im Bett, sitzen vor dem Fernseher oder am
##    Schreibtisch, kochen, gehen über Innentüren und Treppen (Wege: core.residentPath) durch die Wohnung.
##  - Wer das Haus verlässt, geht zur Wohnungs-/Haustür und über den Gartenweg zur Straße; wer heimkommt, kommt die
##    Straße entlang zur Haustür und geht drinnen an seinen Platz.
##  - Nachmittags spielen Kinder auf den Spielplätzen, ein Elternteil sitzt mit dem Handy auf der Bank.
##  - Drei Innenraum-Leuchten wandern nachts in beleuchtete Räume mit Bewohnern (Fernsehlicht bläulich).

const MAX_INSIDE := 14
const MAX_OUTSIDE := 8
const SEAT_SOFA := 0.46

class Inside:
	var id := ""
	var h: Dictionary
	var human: Human
	var kind := "erwachsen"
	var room := ""
	var u := 0.0
	var v := 0.0
	var floor := 0
	var y := 0.0
	var path: Array = []
	var spot: Variant = null
	var spot_key := ""
	var label := ""
	var leaving := false
	var waiting_path := false

class Outside:
	var id := ""
	var human: Human
	var pts: Array = []          ## Vector3
	var speed := 1.2
	var loop: Array = []
	var sit := false
	var delay := 0.0
	var on_done: Callable

var res: Residential
var core_call: Callable
var player_provider: Callable = func() -> Vector3: return Vector3.ZERO
var inside := {}                 ## id → Inside
var outside := {}                ## id → Outside
var was_home := {}
var people := {}                 ## letzter Stand vom Kern: id → Person
var entries := {}
var lights: Array[OmniLight3D] = []
var _sync := 0.0
var _last_min := -1
var _busy := false
var _play_key := {}
var _dark := false
## G9d: Einbruch – bevorzugte Wohnung, vorgegebene Plätze (aufwachen, nachsehen), Lage für Tests vorgeben
var focus := ""
var overrides := {}                ## Person → {spot, label}
var where_override := {}


func setup(residential: Residential) -> void:
	name = "Bewohner"
	res = residential
	for i in 3:
		var l := OmniLight3D.new()
		l.light_color = Color("ffe2b8")
		l.light_energy = 0.0
		l.omni_range = 6.5
		l.omni_attenuation = 1.6
		l.shadow_enabled = false
		l.position = Vector3(0, -60, 0)
		add_child(l)
		lights.append(l)


## Haus-lokal (u, v) → Welt
static func wx(h: Dictionary, u: float, v: float) -> float:
	return float(h.frame.cx) + float(h.frame.ax) * u + float(h.frame.ix) * v


static func wz(h: Dictionary, u: float, v: float) -> float:
	return float(h.frame.cz) + float(h.frame.az) * u + float(h.frame.iz) * v


static func floor_y(h: Dictionary, f: int) -> float:
	return float(h.plinth) + 0.05 + f * float(h.floorH)


# ------------------------------------------------------------------ Drinnen
func _place(p: Inside) -> void:
	p.human.position = Vector3(wx(p.h, p.u, p.v), floor_y(p.h, p.floor) + p.y, wz(p.h, p.u, p.v))


func _face(p: Inside, du: float, dv: float) -> void:
	var dx := float(p.h.frame.ax) * du + float(p.h.frame.ix) * dv
	var dz := float(p.h.frame.az) * du + float(p.h.frame.iz) * dv
	p.human.rotation = Vector3(0, atan2(-dx, -dz), 0)


func _settle(p: Inside) -> void:
	var s: Dictionary = p.spot
	p.u = float(s.u)
	p.v = float(s.v)
	p.floor = int(s.floor)
	p.room = str(s.room)
	p.y = float(s.y)
	var act := str(s.action) if s.get("action") != null else ""
	if s.pose == "liegen":
		var dx := float(p.h.frame.ax) * float(s.fu) + float(p.h.frame.ix) * float(s.fv)
		var dz := float(p.h.frame.az) * float(s.fu) + float(p.h.frame.iz) * float(s.fv)
		# gekippt (Kopf zur Kopfseite des Betts), Ruhehaltung
		p.human.rotation = Vector3(PI / 2.0, atan2(dx, dz), 0)
		p.y = float(s.y) + 0.12
		p.human.set_motion("stehen", "")
	else:
		_face(p, float(s.fu), float(s.fv))
		p.human.set_motion("sitzen" if s.pose == "sitzen" else "stehen", act)
	_place(p)


func _spawn_inside(person: Dictionary, h: Dictionary, at: Variant) -> Inside:
	var p := Inside.new()
	p.id = str(person.id)
	p.h = h
	p.kind = str(person.kind)
	p.human = Human.create(person.look, int(person.seed))
	p.human.name = "Bewohner_%s" % p.id
	add_child(p.human)
	p.spot = person.spot
	p.spot_key = str(person.spot.key)
	p.label = str(person.label)
	inside[p.id] = p
	if at != null:
		p.room = str(at.room)
		p.u = float(at.u)
		p.v = float(at.v)
		p.floor = int(at.floor)
		p.human.set_motion("gehen", "")
		_place(p)
		_request_path(p, person.spot)
	else:
		_settle(p)
	p.human.update(0.0)
	return p


func _remove_inside(id: String) -> void:
	if inside.has(id):
		(inside[id] as Inside).human.queue_free()
		inside.erase(id)


func _request_path(p: Inside, to: Dictionary) -> void:
	p.waiting_path = true
	var r: Dictionary = await core_call.call("core.residentPath", [p.h.id, {"room": p.room, "u": p.u, "v": p.v}, {"room": to.room, "u": to.u, "v": to.v}])
	p.waiting_path = false
	if not is_instance_valid(p.human):
		return
	p.path = r.value if r.get("ok", false) and r.value is Array else [{"u": to.u, "v": to.v, "floor": to.floor, "y": 0}]
	p.human.rotation.x = 0.0
	p.y = 0.0
	p.human.set_motion("gehen", "")


func _start_leaving(p: Inside) -> void:
	var e: Dictionary = entries.get(_unit_of(p.id), {})
	p.leaving = true
	p.spot = null
	p.spot_key = "raus"
	p.label = "geht aus dem Haus"
	if e.is_empty():
		p.path = []
		return
	_request_path(p, e)


static func _unit_of(person_id: String) -> String:
	return person_id.substr(0, person_id.rfind("-p"))


# ------------------------------------------------------------------ Draußen
func _walk_out(person: Dictionary, h: Dictionary, arriving: bool, delay := 0.0) -> Outside:
	var id := str(person.id)
	if outside.size() >= MAX_OUTSIDE or outside.has(id):
		return null
	var door := Vector3(wx(h, float(h.doorU), float(h.body.v0) - 0.8), 0.0, wz(h, float(h.doorU), float(h.body.v0) - 0.8))
	var gate := Vector3(wx(h, float(h.doorU), -1.2), 0.1, wz(h, float(h.doorU), -1.2))
	var day := int(res.lights_minute / 1440) if res.lights_minute >= 0 else 0
	var dir := -1.0 if OfficePeople.activity_hash(int(person.seed), day) < 0.5 else 1.0
	var far := Vector3(gate.x + float(h.frame.ax) * dir * 35.0, 0.1, gate.z + float(h.frame.az) * dir * 35.0)
	var o := Outside.new()
	o.id = id
	o.human = Human.create(person.look, int(person.seed))
	add_child(o.human)
	var pts: Array = [far, gate, door] if arriving else [door, gate, far]
	o.human.position = pts[0]
	o.human.visible = delay <= 0.0
	o.human.set_motion("gehen", "")
	o.pts = pts.slice(1)
	o.speed = 0.85 if person.kind == "senior" else 1.2
	o.delay = delay
	outside[id] = o
	return o


func _remove_outside(id: String) -> void:
	if outside.has(id):
		(outside[id] as Outside).human.queue_free()
		outside.erase(id)


func _update_playgrounds(list: Array, p: Vector3) -> void:
	for bi in list.size():
		var pg: Dictionary = list[bi]
		var r: Dictionary = pg.rect
		var cx := (float(r.minX) + float(r.maxX)) / 2.0
		var cz := (float(r.minZ) + float(r.maxZ)) / 2.0
		var near := Vector2(cx - p.x, cz - p.z).length() < 70.0
		var kids: Array = pg.kids if near else []
		var key := "play-%d" % bi
		if int(_play_key.get(key, -1)) == kids.size():
			continue
		_play_key[key] = kids.size()
		for k in 4:
			_remove_outside("%s-%d" % [key, k])
		for k in kids.size():
			var seed := int(kids[k].seed)
			var pts: Array = []
			for i in 8:
				pts.append(Vector3(float(r.minX) + 1.0 + OfficePeople.activity_hash(seed, i * 2 + 1) * (float(r.maxX) - float(r.minX) - 2.0), 0.08, float(r.minZ) + 1.0 + OfficePeople.activity_hash(seed, i * 2 + 2) * (float(r.maxZ) - float(r.minZ) - 2.0)))
			var o := Outside.new()
			o.id = "%s-%d" % [key, k]
			o.human = Human.create(kids[k].look, seed)
			add_child(o.human)
			o.human.position = pts[0]
			o.human.set_motion("gehen", "")
			o.pts = pts.slice(1)
			o.loop = pts
			o.speed = 1.6
			outside[o.id] = o
		if kids.size() > 0 and pg.parent != null:
			var b: Dictionary = pg.parent.bench
			var o2 := Outside.new()
			o2.id = "%s-3" % key
			o2.human = Human.create(pg.parent.look, int(pg.parent.seed))
			add_child(o2.human)
			o2.human.position = Vector3(float(b.x), 0.0, float(b.z))
			o2.human.rotation.y = float(b.rotY) + PI
			o2.human.set_motion("sitzen", "handy")
			o2.sit = true
			outside[o2.id] = o2


# ------------------------------------------------------------------ Abgleich mit dem Kern
func _do_sync() -> void:
	if _busy or not core_call.is_valid():
		return
	_busy = true
	var ids: Array = res.loaded.keys()
	var r: Dictionary = await core_call.call("core.residents", [ids])
	_busy = false
	if not r.get("ok", false) or not (r.value is Dictionary):
		return
	apply_state(r.value)


## Zustand vom Kern übernehmen (auch für Tests)
func apply_state(v: Dictionary) -> void:
	var pos: Vector3 = player_provider.call()
	entries = v.get("entries", {})
	var cand: Array = []
	for person in v.get("people", []):
		people[str(person.id)] = person
		var h: Dictionary = res.house_by_id.get(str(person.house), {})
		if h.is_empty() or not res.loaded.has(str(person.house)):
			continue
		var d := Vector2((float(h.rect.minX) + float(h.rect.maxX)) / 2.0 - pos.x, (float(h.rect.minZ) + float(h.rect.maxZ)) / 2.0 - pos.z).length()
		if focus != "" and str(person.unit) == focus:
			d = -1.0
		if overrides.has(str(person.id)):
			person = person.duplicate()
			person.spot = overrides[str(person.id)].spot
			person.label = overrides[str(person.id)].label
		cand.append([d, person, h])
	cand.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0])
	var allowed := {}
	for i in mini(cand.size(), MAX_INSIDE * 2):
		allowed[str(cand[i][1].id)] = true
	var shown := 0
	for c in cand:
		var person: Dictionary = c[1]
		var h: Dictionary = c[2]
		var id := str(person.id)
		var home: bool = person.spot != null
		var was: Variant = was_home.get(id)
		was_home[id] = home
		var p: Inside = inside.get(id)
		if not allowed.has(id):
			if p:
				_remove_inside(id)
			continue
		if not home:
			if p and not p.leaving and was == true:
				_start_leaving(p)
			continue
		if shown >= MAX_INSIDE:
			if p:
				_remove_inside(id)
			continue
		shown += 1
		if p == null:
			if was == false:
				# heimgekommen: draußen zur Haustür, dann drinnen zum Platz
				var o := _walk_out(person, h, true)
				if o:
					o.on_done = func() -> void: _spawn_inside(people.get(id, person), h, entries.get(str(person.unit)))
				else:
					_spawn_inside(person, h, null)
			elif not outside.has(id):
				_spawn_inside(person, h, null)
			continue
		p.label = str(person.label)
		p.leaving = false
		if str(person.spot.key) != p.spot_key:
			p.spot = person.spot
			p.spot_key = str(person.spot.key)
			_request_path(p, person.spot)
	for id in inside.keys():
		if not res.loaded.has(str((inside[id] as Inside).h.id)):
			_remove_inside(id)
	_update_playgrounds(v.get("playgrounds", []), pos)
	_dark = bool(v.get("dark", false))
	_place_lights(_dark, pos)


## Leuchten in beleuchtete Räume mit Bewohnern (nächste zuerst)
func _place_lights(dark: bool, pos: Vector3) -> void:
	var rooms := {}
	if dark:
		for p: Inside in inside.values():
			if not p.path.is_empty() or p.spot == null:
				continue
			var room: Dictionary = {}
			for r in p.h.rooms:
				if r.id == p.spot.room:
					room = r
			if room.is_empty():
				continue
			var u: Dictionary = res.units.get(_unit_of(p.id), {})
			if not (u.get("lit", []) as Array).has(room.kind):
				continue
			var cu := (float(room.box.u0) + float(room.box.u1)) / 2.0
			var cv := (float(room.box.v0) + float(room.box.v1)) / 2.0
			var c := Vector3(wx(p.h, cu, cv), float(room.y0) + float(room.h) - 0.35, wz(p.h, cu, cv))
			rooms[room.id] = [c.distance_to(pos), c, room.kind == "wohnen" and u.get("act", "") == "tv"]
	var list: Array = rooms.values()
	list.sort_custom(func(a: Array, b: Array) -> bool: return a[0] < b[0])
	for i in lights.size():
		var l := lights[i]
		if i >= list.size():
			l.light_energy = 0.0
			l.position.y = -60.0
			continue
		l.position = list[i][1]
		l.light_color = Color("9fb4ff") if list[i][2] else Color("ffe2b8")
		l.light_energy = 1.6 if list[i][2] else 2.4


# ------------------------------------------------------------------ je Bild
func _process(delta: float) -> void:
	if res == null or not res.ok:
		return
	var pos: Vector3 = player_provider.call()
	if not Residential.AREA.has_point(Vector2(pos.x, pos.z)):
		if not inside.is_empty() or not outside.is_empty():
			for id in inside.keys():
				_remove_inside(id)
			for id in outside.keys():
				_remove_outside(id)
			_play_key.clear()
		for l in lights:
			l.light_energy = 0.0
		return
	_sync -= delta
	if _sync <= 0.0 or res.lights_minute != _last_min:
		_sync = 1.0
		_last_min = res.lights_minute
		_do_sync()
		_place_lights(_dark, pos)
	for id in inside.keys():
		var p: Inside = inside[id]
		if not p.path.is_empty():
			var w: Dictionary = p.path[0]
			var tu := float(w.u) - p.u
			var tv := float(w.v) - p.v
			var dist := sqrt(tu * tu + tv * tv)
			var speed := 0.7 if p.kind == "senior" else (1.2 if p.kind == "kind" else 1.0)
			var stp := minf(dist, speed * delta)
			if dist > 0.001:
				p.u += tu / dist * stp
				p.v += tv / dist * stp
				_face(p, tu / dist, tv / dist)
			var ty := floor_y(p.h, int(w.floor)) + float(w.y)
			var cy := floor_y(p.h, p.floor) + p.y
			var ny := cy + (ty - cy) * stp / dist if dist > 0.001 else ty
			p.floor = int(w.floor)
			p.y = ny - floor_y(p.h, p.floor)
			_place(p)
			p.human.speed = speed
			if dist <= stp + 0.001:
				p.path.pop_front()
				if p.path.is_empty() and not p.waiting_path:
					if p.leaving:
						var person: Dictionary = people.get(id, {})
						var h := p.h
						var fl := p.floor
						_remove_inside(id)
						if not person.is_empty():
							_walk_out(person, h, false, fl * 6.0)
						continue
					if p.spot != null:
						_settle(p)
		p.human.update(delta)
	for id in outside.keys():
		var o: Outside = outside[id]
		if o.delay > 0.0:
			o.delay -= delta
			if o.delay > 0.0:
				continue
			o.human.visible = true
		if not o.pts.is_empty():
			var t: Vector3 = o.pts[0]
			var r := o.human.position
			var d := Vector2(t.x - r.x, t.z - r.z).length()
			var stp := minf(d, o.speed * delta)
			if d > 0.001:
				o.human.position = Vector3(r.x + (t.x - r.x) / d * stp, t.y, r.z + (t.z - r.z) / d * stp)
				o.human.rotation.y = atan2(-(t.x - r.x), -(t.z - r.z))
			o.human.speed = o.speed
			if d <= stp + 0.001:
				o.pts.pop_front()
				if o.pts.is_empty() and not o.loop.is_empty():
					o.pts = o.loop.duplicate()
			if o.pts.is_empty() and not o.sit:
				var done := o.on_done
				_remove_outside(id)
				if done.is_valid():
					done.call()
				continue
		o.human.update(delta)


## sichtbare Bewohner (Tests)
func visible_list() -> Array:
	var out: Array = []
	for p: Inside in inside.values():
		out.append({"id": p.id, "label": p.label, "pose": "gehen" if not p.path.is_empty() else (str(p.spot.pose) if p.spot != null else "gehen"), "pos": p.human.position})
	return out


## G9d: Platz einer Person vorgeben (null = freigeben)
func set_override(id: String, spot: Variant, label: String) -> void:
	if spot == null:
		overrides.erase(id)
	else:
		overrides[id] = {"spot": spot, "label": label}
	_sync = 0.0
	var p: Inside = inside.get(id)
	if p and spot != null and str(spot.key) != p.spot_key:
		p.spot = spot
		p.spot_key = str(spot.key)
		p.label = label
		_request_path(p, spot)


## G9d: aktuelle Lage einer Person (Raum, u/v, Geschoss) – leer, wenn nicht sichtbar
func where(id: String) -> Dictionary:
	if where_override.has(id):
		return where_override[id]
	var p: Inside = inside.get(id)
	if p == null:
		return {}
	return {"room": p.room, "u": p.u, "v": p.v, "floor": p.floor, "walking": not p.path.is_empty()}
