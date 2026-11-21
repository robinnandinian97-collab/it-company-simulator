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
## Phase 10: Lichter (nachts leuchtend)
var headlight_mat: StandardMaterial3D
var taillight_mat: StandardMaterial3D
var headlights: Array[SpotLight3D] = []
var night := 0.0


## Nachtstärke 0..1 (Atmosphere): Scheinwerfer/Rückleuchten leuchten, Lichtkegel nur beim gefahrenen Fahrzeug
func set_night(n: float) -> void:
	night = n
	headlight_mat.emission_energy_multiplier = lerpf(0.3, 6.0, n)
	taillight_mat.emission_energy_multiplier = lerpf(0.4, 3.0, n)
	for sl in headlights:
		sl.visible = driven and n > 0.25
		sl.light_energy = 3.0 * n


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
	# Optik (Phase 10): Karosserie mit Radläufen und sichtbaren Rädern, Motorhaube, Kabine mit Scheiben, Grill,
	# Spiegel, Türfugen, Stoßfänger, Dachträger (Transporter), Scheinwerfer/Rückleuchten (nachts leuchtend)
	var paint := _mat(Color(def.color), 0.28, 0.45)
	paint.clearcoat_enabled = true
	paint.clearcoat = 0.6
	paint.clearcoat_roughness = 0.15
	var dark := _mat(Color("1b1f24"), 0.75, 0.0)
	var plastic := _mat(Color("2a2e33"), 0.6, 0.0)
	var chrome := _mat(Color("c8ccd2"), 0.2, 0.9)
	var glass := _mat(Color("1d2a36"), 0.04, 0.5)
	headlight_mat = _mat(Color("fff6d8"), 0.2, 0.0, Color("fff2c0"))
	taillight_mat = _mat(Color("8f1d17"), 0.3, 0.0, Color("ff3020"))
	var y0 := -0.2
	var van := vtype != "servicewagen"
	var top := y0 + H - 0.5                 # Dachkante
	var waist := y0 + (H - 0.5) * 0.52      # Fensterunterkante
	var body_bottom := 0.06                 # Unterkante der Karosserie (Räder darunter sichtbar)
	var cab := 1.55 if van else 2.2         # Länge der Fahrerkabine bis zur Frontscheibe
	var hood := 0.75 if van else 1.0        # Motorhaube vor der Frontscheibe
	var front := L / 2.0
	# Karosserie unten (Schweller bis Fensterlinie), oben Laderaum bzw. Kabine
	_box(Vector3(W, waist - body_bottom, L - 0.12), Vector3(0, (waist + body_bottom) / 2.0, 0), paint)
	if van:
		_box(Vector3(W, top - waist, L - hood - 0.1), Vector3(0, (top + waist) / 2.0, -hood / 2.0), paint)
	else:
		_box(Vector3(W - 0.08, top - waist, L - hood - 1.0), Vector3(0, (top + waist) / 2.0, -0.35), paint)
	# Motorhaube (leicht abgesenkt) und Frontscheibe (schräg)
	_box(Vector3(W - 0.06, 0.06, hood), Vector3(0, waist + 0.02, front - hood / 2.0 - 0.06), paint)
	var ws := _box(Vector3(W - 0.14, (top - waist) * 1.12, 0.04), Vector3(0, (top + waist) / 2.0, front - hood - 0.12), glass)
	ws.rotation.x = -0.32 if van else -0.6
	# Seitenfenster der Kabine (beide Seiten), beim Servicewagen auch hinten
	for sx in [-1.0, 1.0]:
		_box(Vector3(0.03, (top - waist) * 0.72, cab * 0.55), Vector3(sx * (W / 2.0 + 0.005), (top + waist) / 2.0 + 0.02, front - hood - cab * 0.38), glass)
		if not van:
			_box(Vector3(0.03, (top - waist) * 0.72, 0.9), Vector3(sx * (W / 2.0 - 0.035), (top + waist) / 2.0 + 0.02, -0.55), glass)
		# Türfugen (Fahrer-/Schiebetür) und Griffe
		_box(Vector3(0.012, waist - body_bottom + (top - waist) * 0.8, 0.012), Vector3(sx * (W / 2.0 + 0.006), (waist + body_bottom) / 2.0 + 0.2, front - hood - cab * 0.72), dark)
		if van:
			_box(Vector3(0.012, top - body_bottom - 0.15, 0.012), Vector3(sx * (W / 2.0 + 0.006), (top + body_bottom) / 2.0, front - hood - cab - 1.1), dark)
		_box(Vector3(0.03, 0.03, 0.16), Vector3(sx * (W / 2.0 + 0.015), waist - 0.1, front - hood - cab * 0.55), chrome)
		# Außenspiegel
		_box(Vector3(0.18, 0.14, 0.06), Vector3(sx * (W / 2.0 + 0.09), waist + 0.12, front - hood - 0.05), plastic)
		# Radläufe (dunkel, leicht über die Karosserie stehend)
		for zf in [1.0, -1.0]:
			_box(Vector3(0.05, 0.36, 0.86), Vector3(sx * (W / 2.0 + 0.012), 0.2, zf * (L / 2.0 - 0.85)), plastic)
	# Front: Grill, Scheinwerfer, Stoßfänger; Heck: Rückleuchten, Stoßfänger, Hecktürfuge
	_box(Vector3(W * 0.52, 0.28, 0.04), Vector3(0, waist - 0.2, front + 0.0), plastic)
	for k in 4:
		_box(Vector3(W * 0.48, 0.015, 0.045), Vector3(0, waist - 0.3 + k * 0.065, front + 0.002), chrome)
	for sx in [-1.0, 1.0]:
		_box(Vector3(0.3, 0.13, 0.05), Vector3(sx * (W / 2.0 - 0.24), waist - 0.14, front - 0.01), headlight_mat)
		_box(Vector3(0.16, 0.34, 0.05), Vector3(sx * (W / 2.0 - 0.12), waist + 0.05, -front + 0.04), taillight_mat)
	_box(Vector3(W + 0.04, 0.22, 0.12), Vector3(0, body_bottom + 0.11, front - 0.02), plastic)
	_box(Vector3(W + 0.04, 0.22, 0.12), Vector3(0, body_bottom + 0.11, -front + 0.02), plastic)
	if van:
		_box(Vector3(0.012, top - body_bottom - 0.2, 0.012), Vector3(0, (top + body_bottom) / 2.0, -front + 0.055), dark)
		# Dachträger mit Leiter
		for zr in [-1.0, 0.0, 1.0]:
			_box(Vector3(W - 0.2, 0.04, 0.05), Vector3(0, top + 0.08, -hood / 2.0 + zr * (L - hood) * 0.35), chrome)
		for sx in [-1.0, 1.0]:
			_box(Vector3(0.04, 0.05, (L - hood) * 0.75), Vector3(sx * (W / 2.0 - 0.12), top + 0.12, -hood / 2.0), chrome)
	else:
		_box(Vector3(W - 0.12, 0.04, L - hood - 1.1), Vector3(0, top + 0.02, -0.35), paint)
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
	wheel_mesh.radial_segments = 20
	var rim_mesh := CylinderMesh.new()
	rim_mesh.top_radius = 0.2
	rim_mesh.bottom_radius = 0.2
	rim_mesh.height = 0.25
	rim_mesh.radial_segments = 12
	for is_front in [true, false]:
		for sx in [-1.0, 1.0]:
			var w := VehicleWheel3D.new()
			w.position = Vector3(sx * (W / 2.0 - 0.2), 0.0, (L / 2.0 - 0.85) * (1.0 if is_front else -1.0))
			w.use_as_steering = is_front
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
			var rim := MeshInstance3D.new()
			rim.mesh = rim_mesh
			rim.material_override = chrome
			rim.rotation.z = PI / 2.0
			w.add_child(rim)
			add_child(w)
	# Scheinwerferkegel (nur beim gefahrenen Fahrzeug bei Nacht)
	for sx in [-1.0, 1.0]:
		var sl := SpotLight3D.new()
		sl.position = Vector3(sx * (W / 2.0 - 0.3), waist - 0.14, front + 0.05)
		sl.rotation = Vector3(-0.08, PI, 0)
		sl.spot_range = 38.0
		sl.spot_angle = 32.0
		sl.light_energy = 0.0
		sl.light_color = Color("fff1d6")
		sl.shadow_enabled = false
		sl.visible = false
		add_child(sl)
		headlights.append(sl)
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
	set_night(night)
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
