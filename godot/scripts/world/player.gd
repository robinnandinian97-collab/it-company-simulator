class_name Player
extends CharacterBody3D
## Third-Person-Spielfigur (Phase 5): laufen, rennen, springen, interagieren (E), tragen.
##   WASD bewegen (relativ zur Kamera) · Umschalt rennen · Leertaste springen · Maus Kamera · Mausrad Abstand
##   E interagieren (Tür, Fahrzeug, Karton aufheben/ablegen) · F Flugmodus (Überblick, ohne Kollision)
## Figur und Animation bestehen aus Grundkörpern (keine externen Dateien); die Kamera hängt an einem SpringArm und
## rückt bei Wänden automatisch näher an die Figur heran.

signal interact_requested(target: Node)

const WALK := 3.6
const RUN := 6.5
const CARRY_SPEED := 3.0
const JUMP := 4.0
const FLY := 30.0
const EYE := 1.6
const REACH := 2.4

var camera: Camera3D
var pivot: Node3D          ## Kameradrehpunkt (Kopfhöhe), dreht sich unabhängig von der Figur
var arm: SpringArm3D
var model: Node3D
var flying := false
## false = Figur gesteuert durch etwas anderes (z. B. sitzt im Fahrzeug)
var active := true
## Für Tests: Bewegung ohne Tastatur (x = rechts, y = vorwärts, relativ zur Blickrichtung view_yaw)
var input_override := Vector2.ZERO
var use_override := false
var carried: Carriable = null
## true = im Gespräch (Kundendialog): Figur bleibt sichtbar, nimmt aber keine Eingaben an
var frozen := false
## aktuelles Ziel für E (Node mit interact_prompt()/interact())
var target: Node = null

var view_yaw := 0.0
var view_pitch := -0.25
var _limbs := {}
var _phase := 0.0
var _gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity", 9.8)


func _init() -> void:
	name = "Player"
	var shape := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.3
	capsule.height = 1.75
	shape.shape = capsule
	shape.position.y = 0.875
	add_child(shape)
	floor_snap_length = 0.3
	_build_model()
	pivot = Node3D.new()
	pivot.top_level = true
	add_child(pivot)
	arm = SpringArm3D.new()
	arm.spring_length = 3.6
	arm.margin = 0.2
	var probe := SphereShape3D.new()
	probe.radius = 0.25
	arm.shape = probe
	pivot.add_child(arm)
	camera = Camera3D.new()
	camera.fov = 70.0
	camera.far = 1500.0
	arm.add_child(camera)


func _ready() -> void:
	arm.add_excluded_object(get_rid())
	add_to_group("player")


## ---------------------------------------------------------------- Modell
func _part(mesh: Mesh, color: Color, pos: Vector3, parent: Node3D) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.8
	mi.mesh = mesh
	mi.material_override = m
	mi.position = pos
	parent.add_child(mi)
	return mi


func _limb(nm: String, pivot_pos: Vector3, length: float, radius: float, color: Color) -> Node3D:
	var j := Node3D.new()
	j.name = nm
	j.position = pivot_pos
	model.add_child(j)
	var c := CapsuleMesh.new()
	c.radius = radius
	c.height = length
	c.radial_segments = 8
	c.rings = 2
	_part(c, color, Vector3(0, -length / 2.0, 0), j)
	_limbs[nm] = j
	return j


func _build_model() -> void:
	model = Node3D.new()
	model.name = "Model"
	add_child(model)
	var shirt := Color("2f6fb5")  # Firmenpolo
	var pants := Color("2b3138")
	var skin := Color("e0b392")
	var torso := CapsuleMesh.new()
	torso.radius = 0.22
	torso.height = 0.7
	torso.radial_segments = 10
	_part(torso, shirt, Vector3(0, 1.22, 0), model)
	var head := SphereMesh.new()
	head.radius = 0.13
	head.height = 0.27
	head.radial_segments = 12
	head.rings = 6
	_part(head, skin, Vector3(0, 1.7, 0), model)
	var hair := SphereMesh.new()
	hair.radius = 0.135
	hair.height = 0.16
	hair.radial_segments = 12
	hair.rings = 4
	_part(hair, Color("3b2a1e"), Vector3(0, 1.77, 0.01), model)
	_limb("leg_l", Vector3(-0.1, 0.9, 0), 0.86, 0.085, pants)
	_limb("leg_r", Vector3(0.1, 0.9, 0), 0.86, 0.085, pants)
	_limb("arm_l", Vector3(-0.29, 1.48, 0), 0.62, 0.065, shirt)
	_limb("arm_r", Vector3(0.29, 1.48, 0), 0.62, 0.065, shirt)


func _animate(delta: float, speed: float) -> void:
	var moving := speed > 0.3 and is_on_floor()
	_phase += delta * speed * 2.4 if moving else 0.0
	var amp := clampf(speed / RUN, 0.0, 1.0) * 0.75 if moving else 0.0
	var swing := sin(_phase) * amp
	_limbs.leg_l.rotation.x = lerpf(_limbs.leg_l.rotation.x, swing, 0.4)
	_limbs.leg_r.rotation.x = lerpf(_limbs.leg_r.rotation.x, -swing, 0.4)
	if carried:
		# Arme nach vorn: Karton halten
		_limbs.arm_l.rotation.x = lerpf(_limbs.arm_l.rotation.x, -1.25, 0.3)
		_limbs.arm_r.rotation.x = lerpf(_limbs.arm_r.rotation.x, -1.25, 0.3)
	else:
		_limbs.arm_l.rotation.x = lerpf(_limbs.arm_l.rotation.x, -swing * 0.8, 0.4)
		_limbs.arm_r.rotation.x = lerpf(_limbs.arm_r.rotation.x, swing * 0.8, 0.4)
	if not is_on_floor():
		_limbs.leg_l.rotation.x = lerpf(_limbs.leg_l.rotation.x, -0.5, 0.2)
		_limbs.leg_r.rotation.x = lerpf(_limbs.leg_r.rotation.x, 0.3, 0.2)


## ---------------------------------------------------------------- Steuerung
func place(x: float, z: float, yaw: float) -> void:
	global_position = Vector3(x, 0.05, z)
	model.rotation.y = yaw
	view_yaw = yaw
	velocity = Vector3.ZERO
	_update_camera()


## Blickrichtung (Weltwinkel): Vorwärts = (-sin yaw, -cos yaw), wie Godot rotation.y
func facing_yaw() -> float:
	return model.rotation.y


func set_flying(on: bool) -> void:
	flying = on
	for c in get_children():
		if c is CollisionShape3D:
			c.disabled = on
	model.visible = not on
	arm.spring_length = 0.0 if on else 3.6
	if not on:
		global_position.y = maxf(global_position.y, 0.05)


## Freie Kameraposition (Leistungsmessung, Überblick)
func set_view(pos: Vector3, yaw: float, pitch: float) -> void:
	if not flying:
		set_flying(true)
	global_position = pos - Vector3(0, EYE, 0)
	view_yaw = yaw
	view_pitch = pitch
	_update_camera()


func set_active(on: bool) -> void:
	active = on
	visible = on
	for c in get_children():
		if c is CollisionShape3D:
			c.disabled = not on or flying
	if not on:
		velocity = Vector3.ZERO
		target = null


func _unhandled_input(event: InputEvent) -> void:
	if not active or frozen:
		return
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		view_yaw -= event.relative.x * 0.0025
		view_pitch = clampf(view_pitch - event.relative.y * 0.0025, -1.3, 0.9)
	elif event is InputEventMouseButton and event.pressed and not flying:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			arm.spring_length = maxf(1.4, arm.spring_length - 0.4)
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			arm.spring_length = minf(7.0, arm.spring_length + 0.4)
	elif event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_F:
			set_flying(not flying)
		elif event.keycode == KEY_E and not flying:
			interact()


## E: Ziel bedienen oder getragenen Karton ablegen
func interact() -> void:
	if carried and (target == null or not target.has_method("accepts_drop")):
		drop()
		return
	if target:
		interact_requested.emit(target)


func _move_input() -> Vector2:
	if use_override:
		return input_override
	if frozen:
		return Vector2.ZERO
	var v := Vector2.ZERO
	if Input.is_key_pressed(KEY_W): v.y += 1
	if Input.is_key_pressed(KEY_S): v.y -= 1
	if Input.is_key_pressed(KEY_D): v.x += 1
	if Input.is_key_pressed(KEY_A): v.x -= 1
	return v.normalized() if v.length() > 1.0 else v


func _update_camera() -> void:
	pivot.global_position = global_position + Vector3(0, EYE, 0)
	pivot.rotation = Vector3(view_pitch, view_yaw, 0)
	if flying:
		pivot.rotation.x = view_pitch


func _physics_process(delta: float) -> void:
	if not active:
		return
	var inp := _move_input()
	var wish := Basis(Vector3.UP, view_yaw) * Vector3(inp.x, 0, -inp.y)
	if flying:
		var up := 0.0
		if Input.is_key_pressed(KEY_E): up += 1
		if Input.is_key_pressed(KEY_Q): up -= 1
		var fwd := -pivot.global_transform.basis.z * inp.y + pivot.global_transform.basis.x * inp.x
		global_position += (fwd + Vector3.UP * up) * FLY * (2.0 if Input.is_key_pressed(KEY_SHIFT) else 1.0) * delta
		velocity = Vector3.ZERO
		_update_camera()
		return
	var running := Input.is_key_pressed(KEY_SHIFT) and not use_override and not frozen and carried == null
	var speed := (RUN if running else WALK) if carried == null else CARRY_SPEED
	velocity.x = wish.x * speed
	velocity.z = wish.z * speed
	if is_on_floor():
		if Input.is_key_pressed(KEY_SPACE) and not use_override and not frozen and carried == null:
			velocity.y = JUMP
	else:
		velocity.y -= _gravity * delta
	move_and_slide()
	if global_position.y < -5.0:
		global_position.y = 0.1
		velocity = Vector3.ZERO
	# Figur dreht sich in Laufrichtung
	if wish.length() > 0.1:
		var target_yaw := atan2(-wish.x, -wish.z)
		model.rotation.y = lerp_angle(model.rotation.y, target_yaw, minf(1.0, delta * 12.0))
	_animate(delta, Vector2(velocity.x, velocity.z).length())
	_update_camera()
	_find_target()
	if carried:
		carried.global_position = global_position + Basis(Vector3.UP, model.rotation.y) * Vector3(0, 1.05, -0.55)
		carried.global_rotation = Vector3(0, model.rotation.y, 0)


## ---------------------------------------------------------------- Interaktion
## Nächstes bedienbares Objekt vor der Figur (Gruppe „interactable“, Methoden interact_prompt()/interact())
func _find_target() -> void:
	var best: Node = null
	var best_score := INF
	var fwd := Basis(Vector3.UP, model.rotation.y) * Vector3.FORWARD
	var me := global_position + Vector3(0, 1.0, 0)
	for n in get_tree().get_nodes_in_group("interactable"):
		if n == carried or not n.is_inside_tree() or not n.visible:
			continue
		var p: Vector3 = n.interact_point() if n.has_method("interact_point") else (n as Node3D).global_position
		var d := p - me
		d.y *= 0.5
		var dist := d.length()
		var reach: float = n.interact_reach() if n.has_method("interact_reach") else REACH
		if dist > reach:
			continue
		var facing := fwd.dot(Vector3(d.x, 0, d.z).normalized()) if dist > 0.05 else 1.0
		if facing < 0.2:
			continue
		var score := dist * (2.0 - facing)
		if score < best_score:
			best_score = score
			best = n
	target = best


func prompt() -> String:
	if flying or not active:
		return ""
	if target and target.has_method("interact_prompt"):
		return "E – %s" % target.interact_prompt(self)
	if carried:
		return "E – %s ablegen" % carried.label
	return ""


func pick_up(c: Carriable) -> void:
	if carried:
		return
	carried = c
	c.set_carried(true)


func drop() -> void:
	if not carried:
		return
	var c := carried
	carried = null
	var pos := global_position + Basis(Vector3.UP, model.rotation.y) * Vector3(0, 0.0, -0.75)
	c.set_carried(false)
	c.global_position = Vector3(pos.x, c.half_height + 0.02, pos.z)
	c.global_rotation = Vector3(0, model.rotation.y, 0)
