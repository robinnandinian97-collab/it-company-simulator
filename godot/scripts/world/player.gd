class_name Player
extends CharacterBody3D
## Spielfigur (Phase 5, G3 – GRAPHICS_UPGRADE.md): Ich-Perspektive als Standard wie im Hauptspiel, Third Person
## umschaltbar (V). Laufen, rennen, springen, interagieren (E), tragen.
##   WASD bewegen (relativ zur Blickrichtung) · Umschalt rennen · Leertaste springen · Maus umsehen
##   V Ich-Perspektive ↔ Third Person (Mausrad: Kameraabstand) · E interagieren · F Flugmodus (Überblick)
## Bewegungswerte, Kopfwippen und Blickgrenzen wie src/player/PlayerController.ts; Mausempfindlichkeit, Y-Invertierung,
## Sichtfeld und Kopfwippen aus den Einstellungen (G5a: je PC, user://einstellungen.cfg – Menü „Einstellungen“).
## In der Ich-Perspektive ist die eigene Figur nur als Schatten sichtbar.

signal interact_requested(target: Node)
signal view_mode_changed(first_person: bool)
## G10: Schritt (wie PlayerController.onStep – Schrittlänge 0,68 m, rennend 0,85 m)
signal stepped(running: bool)
## G4b: Getragenes abgelegt (Lieferkisten merkt sich der Kern)
signal dropped(c: Carriable)

## Werte wie im Hauptspiel (PlayerController.ts)
const WALK := 3.0
const RUN := 5.4
const CARRY_SPEED := 2.8
const ACCEL := 14.0
const JUMP := 5.2
const GRAVITY := 18.0
const FLY := 30.0
const EYE := 1.65
const REACH := 2.4
const BASE_MOUSE := 0.0022
const MAX_PITCH := deg_to_rad(86.0)
const TP_DISTANCE := 3.6

var camera: Camera3D
var pivot: Node3D          ## Kameradrehpunkt (Augenhöhe), dreht sich mit dem Blick
var arm: SpringArm3D
var model: Node3D
var human: Human = null       ## G12: Spielfigur mit gespeichertem Aussehen (Charakter-Editor); sonst einfache Figur
var _look_key := ""
var flying := false
## Ich-Perspektive (Standard) oder Third Person
var first_person := true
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
## Faktor auf die Laufgeschwindigkeit (Inventarlast, Energydrink – aus dem Kern)
var speed_factor := 1.0
var boost := 1.0           ## G12: Kaffee (1,15 für 90/180 s, wie im Hauptspiel)
## Augenhöhe verschieben (Ducken beim Einbruch, G9d)
var eye_offset := 0.0

## Einstellungen (Spielstand): Mausempfindlichkeit 0,2–3, Y invertiert, Sichtfeld 60–100°, Kopfwippen
var mouse_sensitivity := 1.0
var invert_y := false
var head_bob := true

var view_yaw := 0.0
var view_pitch := 0.0
var _tp_distance := TP_DISTANCE
var _limbs := {}
var _phase := 0.0
var _bob_phase := 0.0
var _bob_amount := 0.0
var _step_dist := 0.0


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
	arm.spring_length = 0.0
	arm.margin = 0.2
	var probe := SphereShape3D.new()
	probe.radius = 0.25
	arm.shape = probe
	pivot.add_child(arm)
	camera = Camera3D.new()
	camera.fov = 75.0
	camera.near = 0.05
	camera.far = 1500.0
	arm.add_child(camera)
	_apply_view_mode()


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


## G12: Aussehen aus dem Spielstand (state.avatar) – gleiche Figur wie im Charakter-Editor und im Hauptspiel
func set_look(look: Dictionary) -> void:
	var key := JSON.stringify(look)
	if look.is_empty() or key == _look_key or not HumanBody.shared().ok:
		return
	_look_key = key
	if human:
		human.queue_free()
	human = Human.create(look, 11)
	human.name = "Spielfigur"
	for c in model.get_children():
		if c is Node3D:
			(c as Node3D).visible = false
	model.add_child(human)
	_apply_view_mode()


func _animate(delta: float, speed: float) -> void:
	if human:
		var moving_h := speed > 0.3 and is_on_floor()
		human.speed = speed
		human.set_motion(("rennen" if speed > WALK + 0.6 else "gehen") if moving_h else "stehen")
		human.update(delta)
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


## ---------------------------------------------------------------- Ansicht
## Ich-Perspektive: Kamera im Kopf, eigene Figur nur als Schatten. Third Person: Kamera am Federarm hinter der Figur.
func set_first_person(on: bool) -> void:
	if first_person == on:
		return
	first_person = on
	_apply_view_mode()
	view_mode_changed.emit(on)


func _apply_view_mode() -> void:
	var fp := first_person and not flying
	arm.spring_length = 0.0 if (fp or flying) else _tp_distance
	view_pitch = clampf(view_pitch, -MAX_PITCH, MAX_PITCH if fp or flying else 0.9)
	var shadow_mode := GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY if fp else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	for n in model.find_children("*", "GeometryInstance3D", true, false):
		(n as GeometryInstance3D).cast_shadow = shadow_mode
	model.visible = not flying


## Einstellungen übernehmen (Schlüssel wie src/state/settings.ts; Quelle: GameMenu, je PC gespeichert)
func apply_settings(s: Dictionary) -> void:
	mouse_sensitivity = clampf(float(s.get("mouseSensitivity", 1.0)), 0.2, 3.0)
	invert_y = bool(s.get("invertY", false))
	head_bob = bool(s.get("headBob", true))
	camera.fov = clampf(float(s.get("fov", 75.0)), 60.0, 100.0)


## ---------------------------------------------------------------- Steuerung
func place(x: float, z: float, yaw: float, y := 0.05) -> void:
	global_position = Vector3(x, y, z)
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
	_apply_view_mode()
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


## Umsehen schon in _input: bei gefangener Maus steht der Zeiger in der Bildmitte – ein Bedienelement dort
## (Fadenkreuz, Hinweis) würde die Bewegung sonst verschlucken, bevor _unhandled_input sie bekommt
func _input(event: InputEvent) -> void:
	if active and not frozen and event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		look(event.relative)


func _unhandled_input(event: InputEvent) -> void:
	if not active or frozen:
		return
	if event is InputEventMouseButton and event.pressed and not flying and not first_person:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			_tp_distance = maxf(1.4, _tp_distance - 0.4)
			arm.spring_length = _tp_distance
		elif event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_tp_distance = minf(7.0, _tp_distance + 0.4)
			arm.spring_length = _tp_distance
	elif event is InputEventKey and event.pressed and not event.echo:
		if event.keycode == KEY_F:
			# G12: F = Zweitaktion des Ziels (wie im Hauptspiel, z. B. Personalakte); sonst Flugmodus
			if not flying and target and target.has_method("secondary_prompt") and str(target.secondary_prompt()) != "":
				target.secondary()
			else:
				set_flying(not flying)
		elif event.keycode == KEY_V and not flying:
			set_first_person(not first_person)
		elif event.keycode == KEY_E and not flying:
			interact()


## Umsehen um eine Mausbewegung (Pixel): Empfindlichkeit und Y-Invertierung aus den Einstellungen
func look(relative: Vector2) -> void:
	var sens := BASE_MOUSE * mouse_sensitivity
	view_yaw -= relative.x * sens
	view_pitch -= relative.y * sens * (-1.0 if invert_y else 1.0)
	view_pitch = clampf(view_pitch, -MAX_PITCH, MAX_PITCH if first_person or flying else 0.9)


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
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP): v.y += 1
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN): v.y -= 1
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT): v.x += 1
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT): v.x -= 1
	return v.normalized() if v.length() > 1.0 else v


func _update_camera() -> void:
	var bob := Vector3.ZERO
	if first_person and not flying and _bob_amount > 0.001:
		# Kopfwippen wie im Hauptspiel: auf und ab mit leichtem Seitenpendel
		bob = Basis(Vector3.UP, view_yaw) * Vector3(cos(_bob_phase * 0.5) * 0.025, absf(sin(_bob_phase)) * 0.045 - 0.02, 0) * _bob_amount
	pivot.global_position = global_position + Vector3(0, EYE + eye_offset, 0) + bob
	pivot.rotation = Vector3(view_pitch, view_yaw, 0)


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
	var speed := ((RUN if running else WALK) if carried == null else CARRY_SPEED) * speed_factor * boost
	# Weiches Beschleunigen/Abbremsen, in der Luft weniger Kontrolle (wie im Hauptspiel)
	var t := 1.0 - exp(-(ACCEL if is_on_floor() else ACCEL * 0.25) * delta)
	velocity.x += (wish.x * speed - velocity.x) * t
	velocity.z += (wish.z * speed - velocity.z) * t
	if is_on_floor():
		if Input.is_key_pressed(KEY_SPACE) and not use_override and not frozen and carried == null:
			velocity.y = JUMP
	else:
		velocity.y -= GRAVITY * delta
	move_and_slide()
	# durch den Boden gefallen → zurück auf die Straße (der Keller liegt unter der Welt bei Keller.KELLER_Y, G9c)
	var y := global_position.y
	if y < Keller.KELLER_Y - 5.0 or (y < -5.0 and y > Keller.KELLER_Y + 4.0):
		global_position.y = 0.1
		velocity = Vector3.ZERO
	var hspeed := Vector2(velocity.x, velocity.z).length()
	if first_person:
		# Ich-Perspektive: Körper folgt dem Blick (Schatten passt zur Blickrichtung)
		model.rotation.y = view_yaw
	elif wish.length() > 0.1:
		# Third Person: Figur dreht sich in Laufrichtung
		model.rotation.y = lerp_angle(model.rotation.y, atan2(-wish.x, -wish.z), minf(1.0, delta * 12.0))
	var bobbing := head_bob and is_on_floor() and hspeed > 0.5
	_bob_amount = lerpf(_bob_amount, 1.0 if bobbing else 0.0, minf(1.0, delta * 8.0))
	if bobbing:
		_bob_phase += delta * hspeed * 2.2
	if is_on_floor() and hspeed > 0.4:
		_step_dist += hspeed * delta
		var stride := 0.85 if running else 0.68
		if _step_dist >= stride:
			_step_dist -= stride
			stepped.emit(running)
	_animate(delta, hspeed)
	_update_camera()
	_find_target()
	if carried:
		if first_person:
			# vor der Kamera, unten im Bild – folgt dem Blick nach oben/unten nur leicht
			var b := Basis(Vector3.UP, view_yaw)
			carried.global_position = global_position + Vector3(0, EYE - 0.55 + view_pitch * 0.15, 0) + b * Vector3(0, 0, -0.65)
			carried.global_rotation = Vector3(0, view_yaw, 0)
		else:
			carried.global_position = global_position + Basis(Vector3.UP, model.rotation.y) * Vector3(0, 1.05, -0.55)
			carried.global_rotation = Vector3(0, model.rotation.y, 0)


## ---------------------------------------------------------------- Interaktion
## Bedienbares Objekt (Gruppe „interactable“, Methoden interact_prompt()/interact()):
##  - Ich-Perspektive: das Objekt, das am nächsten an der Blickrichtung liegt (Fadenkreuz), nicht hinter Wänden,
##  - Third Person: das nächste Objekt vor der Figur.
func _find_target() -> void:
	var best: Node = null
	var best_score := INF
	var eye := global_position + Vector3(0, EYE, 0)
	var look_flat := Basis(Vector3.UP, view_yaw) * Vector3.FORWARD
	var fwd := Basis(Vector3.UP, model.rotation.y) * Vector3.FORWARD
	var me := global_position + Vector3(0, 1.0, 0)
	for n in get_tree().get_nodes_in_group("interactable"):
		if n == carried or not n.is_inside_tree() or not n.visible:
			continue
		var p: Vector3 = n.interact_point() if n.has_method("interact_point") else (n as Node3D).global_position
		var reach: float = n.interact_reach() if n.has_method("interact_reach") else REACH
		var score: float
		if first_person:
			# Reichweite wie in Third Person; Richtung: waagerecht genau (Fadenkreuz), in der Höhe großzügig – ein
			# Karton am Boden lässt sich anvisieren, ohne steil nach unten zu schauen
			var flat := Vector3(p.x - me.x, (p.y - me.y) * 0.5, p.z - me.z)
			if flat.length() > reach + 0.3:
				continue
			var d := p - eye
			var hd := Vector2(d.x, d.z)
			var h_aim := Vector2(look_flat.x, look_flat.z).dot(hd.normalized()) if hd.length() > 0.3 else 1.0
			if h_aim < 0.8:
				continue
			# direkt am Punkt (z. B. an der Fahrertür) zählt die Höhe nicht
			var v_diff := absf(atan2(d.y, hd.length()) - view_pitch) if hd.length() > 0.3 else 0.0
			if v_diff > 1.15:
				continue
			score = (1.0 - h_aim) * 6.0 + v_diff * 1.2 + d.length() * 0.15
		else:
			var d := p - me
			d.y *= 0.5
			var dist := d.length()
			if dist > reach:
				continue
			var facing := fwd.dot(Vector3(d.x, 0, d.z).normalized()) if dist > 0.05 else 1.0
			if facing < 0.2:
				continue
			score = dist * (2.0 - facing)
		if score < best_score and (not first_person or _visible_from_eye(eye, p, n)):
			best_score = score
			best = n
	target = best


## Sichtprüfung: Strahl vom Auge zum Bedienpunkt trifft nichts anderes (Wand, Tür) deutlich davor
func _visible_from_eye(eye: Vector3, p: Vector3, n: Node) -> bool:
	var space := get_world_3d().direct_space_state
	if space == null:
		return true
	var q := PhysicsRayQueryParameters3D.create(eye, p)
	q.exclude = [get_rid()]
	q.collide_with_areas = false
	var hit := space.intersect_ray(q)
	if hit.is_empty():
		return true
	var col: Node = hit.collider
	if col == n or n.is_ancestor_of(col) or col.is_ancestor_of(n):
		return true
	if carried and (col == carried or carried.is_ancestor_of(col)):
		return true
	return eye.distance_to(hit.position) > eye.distance_to(p) - 0.5


func prompt() -> String:
	if flying or not active:
		return ""
	if target and target.has_method("interact_prompt"):
		var alt := str(target.secondary_prompt()) if target.has_method("secondary_prompt") else ""
		return "E – %s%s" % [target.interact_prompt(self), "   F – %s" % alt if alt != "" else ""]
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
	var yaw := view_yaw if first_person else model.rotation.y
	var pos := global_position + Basis(Vector3.UP, yaw) * Vector3(0, 0.0, -0.75)
	c.set_carried(false)
	c.global_position = Vector3(pos.x, c.half_height + 0.02, pos.z)
	c.global_rotation = Vector3(0, yaw, 0)
	dropped.emit(c)
