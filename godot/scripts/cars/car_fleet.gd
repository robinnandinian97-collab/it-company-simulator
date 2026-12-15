class_name CarFleet
extends Node3D
## Instanzen aller KI- und geparkten Fahrzeuge (G7) – Port von CarInstances (src/world/cars/carFleet.ts):
##   nah (< NEAR m): Detailmodell je Klasse (MultiMesh je Materialgruppe) + Räder (drehen, Vorderräder lenken),
##                   Federung (Nicken beim Bremsen/Beschleunigen, Neigen in Kurven), Bremslicht, Blinker
##   fern:           Fernmodell (ein Mesh mit Vertexfarben + Lichter)
## Jedes Bild werden die Instanzen je Klasse verdichtet: nahe Fahrzeuge belegen die ersten Plätze der Detailmodelle,
## ferne die des Fernmodells; `visible_instance_count` begrenzt das Zeichnen.

const BLINK := 1.4
const TAIL_OFF := Color(0.45, 0.04, 0.03)
const TAIL_ON := Color(1.6, 0.08, 0.05)
const IND_ON := Color(2.2, 1.0, 0.05)
const IND_OFF := Color(0.35, 0.18, 0.03)

class Slot:
	var cls := ""
	var color := Color.WHITE
	var pitch := 0.0
	var pitch_v := 0.0
	var roll := 0.0
	var roll_v := 0.0
	var spin := 0.0
	var steer := 0.0
	var near := false
	var mid := false
	var pos := Vector2.ZERO
	var placed := false
	var body := Transform3D()
	var wheels: Array[Transform3D] = [Transform3D(), Transform3D(), Transform3D(), Transform3D()]
	var brake := false
	var ind := 0
	var is_static := false

var lib: CarLibrary
var slots: Array[Slot] = []
var near_dist := 45.0
## Grenze Fernmodell → Stellvertreter (dritte Stufe, ohne Schatten)
var mid_dist := 110.0
var _by_class := {}         ## Klasse → Array[Slot]
var _near := {}             ## Klasse → {Gruppe: MultiMesh}
var _far := {}              ## Klasse → {body: MultiMesh, lights: MultiMesh, proxy: MultiMesh}
var _tire: MultiMesh
var _rim: MultiMesh
var _t := 0.0
var _night := 0.0
var built := false
var drawn := {"near": 0, "far": 0, "wheels": 0}


func _init() -> void:
	name = "Fahrzeuge"
	lib = CarLibrary.shared()


## Fahrzeug anmelden (vor build) – liefert die Nummer
func add(cls: String, color: Color, is_static := false) -> int:
	var s := Slot.new()
	s.cls = cls if lib.index.get("classes", {}).has(cls) else "limousine"
	s.color = color
	s.spin = randf() * 6.0
	s.is_static = is_static
	slots.append(s)
	if not _by_class.has(s.cls):
		_by_class[s.cls] = []
	(_by_class[s.cls] as Array).append(s)
	return slots.size() - 1


func _mm(mesh: Mesh, n: int, colors: bool, shadows: bool) -> MultiMesh:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = colors
	mm.mesh = mesh
	mm.instance_count = maxi(1, n)
	mm.visible_instance_count = 0
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Instanzen liegen in der ganzen Stadt: keine Aussonderung über die Gesamtgrenze
	mmi.custom_aabb = AABB(Vector3(-2000, -10, -2000), Vector3(4000, 30, 4000))
	add_child(mmi)
	return mm


## Meshes anlegen (nach allen add)
func build() -> void:
	if not lib.ok:
		return
	for cls: String in _by_class.keys():
		var n: int = (_by_class[cls] as Array).size()
		var meshes := {}
		var nm := lib.near_meshes(cls)
		for g: String in nm.keys():
			meshes[g] = _mm(nm[g], n, g in ["paint", "tail", "indL", "indR"], g in ["paint", "dark"])
		_near[cls] = meshes
		var fm := lib.far_meshes(cls)
		_far[cls] = {"body": _mm(fm.body, n, true, true), "lights": _mm(fm.lights, n, false, false), "proxy": _mm(lib.proxy_mesh(cls), n, true, false)}
	var total := slots.size() * 4
	_tire = _mm(lib.wheel_mesh(0, "tire"), total, false, true)
	_rim = _mm(lib.wheel_mesh(0, "rim"), total, false, false)
	built = true


## Lage setzen. yaw: Front (lokal +Z) zeigt nach (sin yaw, cos yaw); viewer = Kamera (x, z)
func set_pose(id: int, pos: Vector2, yaw: float, speed: float, accel: float, yaw_rate: float, brake: bool, indicator: int, dt: float, viewer: Vector2) -> void:
	if not built:
		return
	var s := slots[id]
	var sp := lib.spec(s.cls)
	var wh := lib.wheels_of(s.cls)
	var near := pos.distance_to(viewer) < near_dist
	var r := float(sp.get("wheelR", 0.33))
	if dt > 0.0:
		var k := 38.0
		var c := 9.0
		var pt := clampf(-accel * 0.0085, -0.045, 0.045)
		var rt := clampf(yaw_rate * speed * 0.0075, -0.055, 0.055)
		s.pitch_v += ((pt - s.pitch) * k - s.pitch_v * c) * dt
		s.pitch += s.pitch_v * dt
		s.roll_v += ((rt - s.roll) * k - s.roll_v * c) * dt
		s.roll += s.roll_v * dt
		s.spin += speed * dt / r
		if wh.size() >= 3:
			var wb := float(wh[0].z) - float(wh[2].z)
			var st := atan(yaw_rate * wb / speed) if absf(speed) > 0.3 else s.steer
			s.steer += (clampf(st, -0.55, 0.55) - s.steer) * minf(1.0, dt * 6.0)
	var q := Basis(Vector3.UP, yaw)
	# Federung: Nicken um X (Front nach unten beim Bremsen), Neigen um Z
	var body := q * Basis(Vector3.BACK, s.roll) * Basis(Vector3.RIGHT, s.pitch)
	s.body = Transform3D(body, Vector3(pos.x, 0.02 + absf(s.pitch) * 0.2, pos.y))
	if near:
		for w in mini(4, wh.size()):
			var e: Dictionary = wh[w]
			var left := float(e.x) > 0.0
			var rb := q
			if e.front:
				rb = rb * Basis(Vector3.UP, s.steer)
			if not left:
				rb = rb * Basis(Vector3.UP, PI)   # Felge nach außen
			rb = rb * Basis(Vector3.RIGHT, s.spin if left else -s.spin)
			var p := q * Vector3(e.x, e.y, e.z) + Vector3(pos.x, 0.0, pos.y)
			s.wheels[w] = Transform3D(rb * Basis().scaled(Vector3(r, r, r)), p)
	s.brake = brake
	s.ind = indicator if indicator != 0 and sin(_t * PI * 2.0 * BLINK) > 0.0 else 0
	s.near = near
	s.pos = pos
	s.mid = pos.distance_to(viewer) < mid_dist
	s.placed = true


## Nach allen set_pose eines Bildes: verdichten und hochladen
func commit(dt: float) -> void:
	if not built:
		return
	_t += dt
	var wi := 0
	var tail_off := Color(TAIL_OFF.r + _night * 0.9, TAIL_OFF.g, TAIL_OFF.b)
	var tail_on := Color(TAIL_ON.r + _night * 0.8, TAIL_ON.g, TAIL_ON.b)
	var n_near := 0
	var n_far := 0
	var n_proxy := 0
	for cls: String in _by_class.keys():
		var nm: Dictionary = _near[cls]
		var fm: Dictionary = _far[cls]
		var ni := 0
		var fi := 0
		var pi := 0
		var px: MultiMesh = fm.proxy
		for s: Slot in _by_class[cls]:
			if not s.placed:
				continue
			if s.near:
				for g: String in nm.keys():
					var mm: MultiMesh = nm[g]
					mm.set_instance_transform(ni, s.body)
					match g:
						"paint":
							mm.set_instance_color(ni, s.color)
						"tail":
							mm.set_instance_color(ni, tail_on if s.brake else tail_off)
						"indL":
							mm.set_instance_color(ni, IND_ON if s.ind == 1 or s.ind == 2 else IND_OFF)
						"indR":
							mm.set_instance_color(ni, IND_ON if s.ind == -1 or s.ind == 2 else IND_OFF)
				for w in 4:
					_tire.set_instance_transform(wi, s.wheels[w])
					_rim.set_instance_transform(wi, s.wheels[w])
					wi += 1
				ni += 1
			elif not s.mid:
				px.set_instance_transform(pi, s.body)
				px.set_instance_color(pi, s.color)
				pi += 1
			else:
				(fm.body as MultiMesh).set_instance_transform(fi, s.body)
				(fm.body as MultiMesh).set_instance_color(fi, s.color)
				(fm.lights as MultiMesh).set_instance_transform(fi, s.body)
				fi += 1
		for g: String in nm.keys():
			(nm[g] as MultiMesh).visible_instance_count = ni
		(fm.body as MultiMesh).visible_instance_count = fi
		(fm.lights as MultiMesh).visible_instance_count = fi
		px.visible_instance_count = pi
		n_proxy += pi
		n_near += ni
		n_far += fi
	_tire.visible_instance_count = wi
	_rim.visible_instance_count = wi
	drawn = {"near": n_near, "far": n_far, "proxy": n_proxy, "wheels": wi}


## Grafik: Grenzen der Detailstufen (nach Sichtweite)
func set_distances(near: float, mid: float) -> void:
	near_dist = near
	mid_dist = mid


func set_night(n: float) -> void:
	_night = n
	lib.set_night(n)
