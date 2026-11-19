class_name Walker
extends CharacterBody3D
## Einfache Ich-Perspektive zum Begehen der Welt (Phase 4: Begehbarkeit, Kollision, Leistungsmessung).
## Die eigentliche Third-Person-Figur mit Animationen, Türen und Fahrzeugen folgt in Phase 5.
##   WASD bewegen · Umschalt rennen · Leertaste springen · Maus umsehen · Esc Maus freigeben
##   F Flugmodus (ohne Kollision, für den Überblick) · Bild↑/↓ im Flugmodus steigen/sinken

const WALK := 4.2
const RUN := 7.0
const FLY := 30.0
const JUMP := 4.2
const EYE := 1.65

var camera: Camera3D
var flying := false
## Für Tests: Bewegung ohne Tastatur (x = rechts, y = vorwärts)
var input_override := Vector2.ZERO
var use_override := false
var _pitch := 0.0
var _gravity: float = ProjectSettings.get_setting("physics/3d/default_gravity", 9.8)


func _init() -> void:
	name = "Walker"
	var shape := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.radius = 0.3
	capsule.height = 1.75
	shape.shape = capsule
	shape.position.y = 0.875
	add_child(shape)
	camera = Camera3D.new()
	camera.position.y = EYE
	camera.fov = 75.0
	camera.far = 1200.0
	add_child(camera)
	floor_snap_length = 0.3
	floor_max_angle = deg_to_rad(50)


func place(x: float, z: float, yaw: float) -> void:
	global_position = Vector3(x, 0.05, z)
	rotation.y = yaw
	_pitch = 0.0
	camera.rotation.x = 0.0
	velocity = Vector3.ZERO


func set_flying(on: bool) -> void:
	flying = on
	for c in get_children():
		if c is CollisionShape3D:
			c.disabled = on
	if not on:
		global_position.y = maxf(global_position.y, 0.05)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		rotation.y -= event.relative.x * 0.0025
		_pitch = clampf(_pitch - event.relative.y * 0.0025, -1.45, 1.45)
		camera.rotation.x = _pitch
	elif event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_F:
		set_flying(not flying)


func _move_input() -> Vector2:
	if use_override:
		return input_override
	var v := Vector2.ZERO
	if Input.is_key_pressed(KEY_W): v.y += 1
	if Input.is_key_pressed(KEY_S): v.y -= 1
	if Input.is_key_pressed(KEY_D): v.x += 1
	if Input.is_key_pressed(KEY_A): v.x -= 1
	return v.normalized() if v.length() > 1.0 else v


func _physics_process(delta: float) -> void:
	var inp := _move_input()
	var basis_flat := Basis(Vector3.UP, rotation.y)
	var wish := basis_flat * Vector3(inp.x, 0, -inp.y)
	if flying:
		var up := 0.0
		if Input.is_key_pressed(KEY_PAGEUP) or Input.is_key_pressed(KEY_E): up += 1
		if Input.is_key_pressed(KEY_PAGEDOWN) or Input.is_key_pressed(KEY_Q): up -= 1
		var fwd := -camera.global_transform.basis.z * inp.y + camera.global_transform.basis.x * inp.x
		global_position += (fwd + Vector3.UP * up) * FLY * (2.0 if Input.is_key_pressed(KEY_SHIFT) else 1.0) * delta
		velocity = Vector3.ZERO
		return
	var speed := RUN if Input.is_key_pressed(KEY_SHIFT) else WALK
	velocity.x = wish.x * speed
	velocity.z = wish.z * speed
	if is_on_floor():
		if Input.is_key_pressed(KEY_SPACE) and not use_override:
			velocity.y = JUMP
	else:
		velocity.y -= _gravity * delta
	move_and_slide()
	# Sicherheitsnetz: nie unter den Boden fallen
	if global_position.y < -5.0:
		global_position.y = 0.1
		velocity = Vector3.ZERO
