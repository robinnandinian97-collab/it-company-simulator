class_name CompanyVehicle
extends VehicleBody3D
## Firmenfahrzeug (Phase 5) – ein Fahrzeug des Fuhrparks aus dem Spielkern (state.fleet.vehicles).
## Physik mit VehicleBody3D (vier gefederte Räder). Fahrzeugfront ist lokal +Z (Godot-Konvention); der Kern speichert
## die Ausrichtung als heading mit Vorwärts = (-sin h, -cos h) → rotation.y = heading + π.
##   W Gas · S Bremse/rückwärts · A/D lenken · Leertaste Handbremse · E aussteigen

const MAX_SPEED := 16.7        ## m/s ≈ 60 km/h (Stadt)
const MAX_REVERSE := 4.0
const STEER_MAX := 0.55

var vehicle_id := ""
var vtype := ""
var plate := ""
var def: Dictionary = {}
var driven := false
## Für Tests: Fahreingaben ohne Tastatur
var use_override := false
var throttle_override := 0.0   ## -1..1
var steer_override := 0.0      ## -1 (links) .. 1 (rechts)
var chase: Camera3D
var _steer := 0.0


static func create(v: Dictionary, types: Dictionary) -> CompanyVehicle:
	var c := CompanyVehicle.new()
	c.vehicle_id = str(v.id)
	c.vtype = str(v.type)
	c.plate = str(v.get("plate", ""))
	c.def = types.get(c.vtype, {"length": 4.6, "width": 1.9, "height": 2.0, "color": "#888888", "name": "Fahrzeug"})
	c.name = "Fahrzeug_" + c.vehicle_id
	c._build()
	return c


func _build() -> void:
	var L: float = def.length
	var W: float = def.width
	var H: float = def.height
	mass = {"servicewagen": 1600.0, "transporter": 2200.0, "it-transporter": 2800.0}.get(vtype, 2000.0)
	center_of_mass_mode = RigidBody3D.CENTER_OF_MASS_MODE_CUSTOM
	center_of_mass = Vector3(0, -0.15, 0)
	can_sleep = true
	# Kollision: Karosserie (Unterkante 0,4 m über dem Boden, wenn das Fahrzeug steht)
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(W, H - 0.5, L)
	cs.shape = bs
	cs.position = Vector3(0, (H - 0.5) / 2.0 - 0.2, 0)
	add_child(cs)
	# Optik
	var paint := _mat(Color(def.color), 0.35, 0.4)
	var dark := _mat(Color("1b1f24"), 0.8, 0.0)
	var glass := _mat(Color("2a3a48"), 0.1, 0.3)
	var lamp := _mat(Color("fff6d8"), 0.3, 0.0, Color("fff2c0"))
	var rear_lamp := _mat(Color("b3261e"), 0.3, 0.0, Color("ff3020"))
	var y0 := -0.2
	_box(Vector3(W, H - 0.55, L - 0.1), Vector3(0, y0 + (H - 0.55) / 2.0 + 0.05, 0), paint)          # Aufbau
	_box(Vector3(W + 0.02, 0.22, L + 0.06), Vector3(0, y0 + 0.11, 0), dark)                           # Stoßfänger/Schweller
	_box(Vector3(W - 0.12, (H - 0.5) * 0.36, 0.04), Vector3(0, y0 + (H - 0.5) * 0.72, L / 2.0 - 0.03), glass)  # Frontscheibe
	_box(Vector3(0.03, (H - 0.5) * 0.3, 0.9), Vector3(W / 2.0, y0 + (H - 0.5) * 0.72, L / 2.0 - 0.9), glass)   # Seitenfenster Fahrer
	_box(Vector3(0.03, (H - 0.5) * 0.3, 0.9), Vector3(-W / 2.0, y0 + (H - 0.5) * 0.72, L / 2.0 - 0.9), glass)
	for sx in [-1.0, 1.0]:
		_box(Vector3(0.32, 0.12, 0.04), Vector3(sx * (W / 2.0 - 0.25), y0 + 0.62, L / 2.0 + 0.01), lamp)
		_box(Vector3(0.18, 0.28, 0.04), Vector3(sx * (W / 2.0 - 0.15), y0 + 0.75, -L / 2.0 - 0.01), rear_lamp)
	# Beschriftung: Firmenname an den Seiten, Kennzeichen vorn und hinten
	for sx in [-1.0, 1.0]:
		var l := Label3D.new()
		l.text = "Nexus IT Systems" + ("\nmobile Werkstatt" if def.get("workshop", false) else "")
		l.font_size = 64
		l.pixel_size = 0.0035
		l.modulate = Color.WHITE if Color(def.color).get_luminance() < 0.5 else Color("1f5fa8")
		l.position = Vector3(sx * (W / 2.0 + 0.012), y0 + (H - 0.5) * 0.45, -0.3)
		l.rotation.y = PI / 2.0 * sx
		l.visibility_range_end = 40.0
		add_child(l)
	for sz in [-1.0, 1.0]:
		var p := Label3D.new()
		p.text = plate
		p.font_size = 40
		p.pixel_size = 0.004
		p.modulate = Color("111111")
		p.outline_size = 0
		_box(Vector3(0.52, 0.12, 0.01), Vector3(0, y0 + 0.36, sz * (L / 2.0 + 0.035)), _mat(Color.WHITE, 0.5, 0.0))
		p.position = Vector3(0, y0 + 0.36, sz * (L / 2.0 + 0.042))
		p.rotation.y = 0.0 if sz > 0 else PI
		p.visibility_range_end = 25.0
		add_child(p)
	# Räder (vorn gelenkt, alle angetrieben)
	var wheel_mesh := CylinderMesh.new()
	wheel_mesh.top_radius = 0.34
	wheel_mesh.bottom_radius = 0.34
	wheel_mesh.height = 0.24
	wheel_mesh.radial_segments = 16
	for front in [true, false]:
		for sx in [-1.0, 1.0]:
			var w := VehicleWheel3D.new()
			w.position = Vector3(sx * (W / 2.0 - 0.2), 0.0, (L / 2.0 - 0.85) * (1.0 if front else -1.0))
			w.use_as_steering = front
			w.use_as_traction = true
			w.wheel_radius = 0.34
			w.wheel_rest_length = 0.2
			w.suspension_travel = 0.25
			w.suspension_stiffness = 45.0
			w.suspension_max_force = mass * 20.0
			w.damping_compression = 0.9
			w.damping_relaxation = 1.2
			w.wheel_friction_slip = 2.8
			w.wheel_roll_influence = 0.15
			var wm := MeshInstance3D.new()
			wm.mesh = wheel_mesh
			wm.material_override = dark
			wm.rotation.z = PI / 2.0
			w.add_child(wm)
			add_child(w)
	add_to_group("interactable")
	add_to_group("door_sensor")
	# Verfolgerkamera (folgt weich, unabhängig von der Fahrzeugdrehung)
	chase = Camera3D.new()
	chase.top_level = true
	chase.fov = 70.0
	chase.far = 1500.0
	add_child(chase)


func _mat(c: Color, rough: float, metal: float, emission := Color.BLACK) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	if emission != Color.BLACK:
		m.emission_enabled = true
		m.emission = emission
		m.emission_energy_multiplier = 0.6
	return m


func _box(size: Vector3, pos: Vector3, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	add_child(mi)
	return mi


## ---------------------------------------------------------------- Pose (Kern-Konvention)
func place(x: float, z: float, heading: float) -> void:
	global_transform = Transform3D(Basis(Vector3.UP, heading + PI), Vector3(x, 0.62, z))
	linear_velocity = Vector3.ZERO
	angular_velocity = Vector3.ZERO


func heading() -> float:
	return wrapf(global_rotation.y - PI, -PI, PI)


func speed_kmh() -> float:
	return linear_velocity.length() * 3.6


## ---------------------------------------------------------------- Bedienung
func interact_point() -> Vector3:
	# Fahrertür (links in Fahrtrichtung = lokal +X)
	return global_transform * Vector3(float(def.width) / 2.0 + 0.2, 0.8, float(def.length) / 2.0 - 1.4)


func interact_reach() -> float:
	return 1.9


func interact_prompt(_player: Node) -> String:
	return "einsteigen (%s, %s)" % [def.get("name", "Fahrzeug"), plate]


## Freie Stelle zum Aussteigen: Fahrerseite, sonst Beifahrerseite, sonst hinter dem Fahrzeug
func exit_point() -> Vector3:
	var W: float = def.width
	var L: float = def.length
	var candidates := [Vector3(W / 2.0 + 0.75, 0, L / 2.0 - 1.4), Vector3(-W / 2.0 - 0.75, 0, L / 2.0 - 1.4), Vector3(0, 0, -L / 2.0 - 0.9), Vector3(0, 0, L / 2.0 + 0.9)]
	var space := get_world_3d().direct_space_state
	var shape := CapsuleShape3D.new()
	shape.radius = 0.3
	shape.height = 1.75
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape
	q.exclude = [get_rid()]
	for c in candidates:
		var p: Vector3 = global_transform * c
		q.transform = Transform3D(Basis(), Vector3(p.x, 0.95, p.z))
		if space.intersect_shape(q, 1).is_empty():
			return Vector3(p.x, 0.05, p.z)
	var fallback: Vector3 = global_transform * candidates[0]
	return Vector3(fallback.x, 0.05, fallback.z)


func set_driven(on: bool) -> void:
	driven = on
	if on:
		sleeping = false
		_place_chase(true)
		chase.current = true
	else:
		engine_force = 0.0
		steering = 0.0
		_steer = 0.0


func _input_state() -> Vector2:
	if use_override:
		return Vector2(steer_override, throttle_override)
	var t := 0.0
	var s := 0.0
	if Input.is_key_pressed(KEY_W): t += 1
	if Input.is_key_pressed(KEY_S): t -= 1
	if Input.is_key_pressed(KEY_A): s -= 1
	if Input.is_key_pressed(KEY_D): s += 1
	return Vector2(s, t)


func _physics_process(delta: float) -> void:
	if not driven:
		# geparkt: Bremse angezogen
		engine_force = 0.0
		brake = 40.0
		steering = move_toward(steering, 0.0, delta)
		return
	var inp := _input_state()
	var fwd_speed := linear_velocity.dot(global_transform.basis.z)
	var force := 2.2 * mass
	brake = 0.0
	engine_force = 0.0
	if inp.y > 0.0:
		if fwd_speed < -0.5:
			brake = 70.0
		elif fwd_speed < MAX_SPEED:
			engine_force = force * inp.y
	elif inp.y < 0.0:
		if fwd_speed > 0.5:
			brake = 70.0
		elif fwd_speed > -MAX_REVERSE:
			engine_force = force * 0.6 * inp.y
	else:
		brake = 2.0  # Motorbremse
	if Input.is_key_pressed(KEY_SPACE) and not use_override:
		brake = 60.0
		engine_force = 0.0
	# Lenkung: bei hoher Geschwindigkeit weniger Einschlag; positiv = links
	var max_steer := lerpf(STEER_MAX, 0.18, clampf(absf(fwd_speed) / MAX_SPEED, 0.0, 1.0))
	_steer = move_toward(_steer, -inp.x * max_steer, delta * 2.2)
	steering = _steer
	_place_chase(false, delta)


func _place_chase(snap: bool, delta := 0.016) -> void:
	var L: float = def.length
	var H: float = def.height
	var back := global_transform.basis.z
	back.y = 0.0
	back = back.normalized()
	var want := global_position - back * (L + 4.0) + Vector3(0, H + 1.6, 0)
	chase.global_position = want if snap else chase.global_position.lerp(want, minf(1.0, delta * 5.0))
	chase.look_at(global_position + Vector3(0, 1.2, 0) + back * 2.0, Vector3.UP)
