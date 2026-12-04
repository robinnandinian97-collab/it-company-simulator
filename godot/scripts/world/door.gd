class_name Door
extends Node3D
## Türen des Firmengebäudes (Phase 5):
##  - Drehtür (innen): mit E öffnen/schließen; Türen zu Ausbauflächen sind gesperrt, solange die Fläche im Spielkern
##    nicht angemietet ist (Anzeige „Nicht angemietet“).
##  - Schiebetür (Eingang): öffnet automatisch, sobald jemand davorsteht, und schließt wieder.
## Türblätter sind AnimatableBody3D – sie schieben die Figur beim Bewegen sanft weg statt durch sie hindurchzugehen.

var kind := "hinged"
var expansion := ""
var locked := false
var locked_prompt := ""     ## Text bei verschlossener Tür (G12: Serverraum – Zutrittskontrolle)
var is_open := false
var width := 1.0
var height := 2.15
var axis := "x"
var _leaves: Array[AnimatableBody3D] = []
var _labels: Array[Label3D] = []
var _amount := 0.0          ## 0 = zu, 1 = offen
var _swing := 1.0           ## Drehrichtung der Drehtür
var _sensor_center := Vector3.ZERO


## Tür in einer Wandöffnung anlegen. axis: Wandrichtung ('x' = Wand entlang X), fixed: Lage der Wand
static func create(o: Dictionary, wall_axis: String, fixed: float, h: float, mats: WorldKit) -> Door:
	var d := Door.new()
	d.kind = str(o.door)
	d.expansion = str(o.get("expansion", ""))
	d.width = o.width
	d.height = h
	d.axis = wall_axis
	d.name = "Tuer_%s_%s" % [d.kind, str(o.at)]
	var center := Vector3(o.at, 0, fixed) if wall_axis == "x" else Vector3(fixed, 0, o.at)
	d.position = center
	d._sensor_center = center
	if d.kind == "sliding":
		for side in [-1.0, 1.0]:
			d._leaves.append(d._leaf(Vector3(d.width / 2.0, h, 0.04), mats.material("glass_door"), Vector3(side * d.width / 4.0, h / 2.0, 0)))
	else:
		var hinge := AnimatableBody3D.new()
		hinge.sync_to_physics = false
		hinge.position = Vector3(-d.width / 2.0 + 0.03, 0, 0)
		d._add_rot(hinge)
		d._leaf(Vector3(d.width - 0.06, h - 0.02, 0.045), mats.material("door_leaf"), Vector3((d.width - 0.06) / 2.0, h / 2.0, 0), hinge)
		# Türgriff
		var grip := MeshInstance3D.new()
		var gm := BoxMesh.new()
		gm.size = Vector3(0.14, 0.03, 0.09)
		gm.material = mats.material("metal")
		grip.mesh = gm
		grip.position = Vector3(d.width - 0.18, 1.05, 0)
		hinge.add_child(grip)
		d._leaves.append(hinge)
	if wall_axis == "z":
		d.rotation.y = PI / 2.0
	if d.expansion != "":
		for side in [-1.0, 1.0]:
			var l := Label3D.new()
			l.text = "Nicht angemietet\nim Firmenmenü anmieten"
			l.font_size = 28
			l.pixel_size = 0.005
			l.modulate = Color("ffe7a8")
			l.outline_size = 8
			l.position = Vector3(0, 1.55, side * 0.07)
			l.rotation.y = 0.0 if side > 0 else PI
			l.visibility_range_end = 15.0
			d.add_child(l)
			d._labels.append(l)
		d.set_locked(true)
	if d.kind == "hinged":
		d.add_to_group("interactable")
	return d


func _add_rot(body: AnimatableBody3D) -> void:
	add_child(body)


func _leaf(size: Vector3, mat: Material, pos: Vector3, parent: Node3D = null) -> AnimatableBody3D:
	var body: AnimatableBody3D
	if parent == null:
		body = AnimatableBody3D.new()
		body.sync_to_physics = false
		body.position = pos
		add_child(body)
		pos = Vector3.ZERO
	else:
		body = parent
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	bm.material = mat
	mi.mesh = bm
	mi.position = pos
	body.add_child(mi)
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	cs.position = pos
	body.add_child(cs)
	return body


func set_locked(on: bool) -> void:
	locked = on
	for l in _labels:
		l.visible = on
	if on:
		is_open = false


## ---------------------------------------------------------------- Bedienung (Drehtür)
func interact_point() -> Vector3:
	return global_position + Vector3(0, 1.0, 0)


func interact_prompt(_player: Node) -> String:
	if locked:
		return locked_prompt if locked_prompt != "" else "Abgeschlossen – Fläche im Firmenmenü anmieten"
	return "Tür schließen" if is_open else "Tür öffnen"


## Öffnet von der Figur weg (Drehrichtung je nach Standort)
func toggle(from: Vector3 = Vector3.ZERO) -> bool:
	if locked or kind != "hinged":
		return false
	if not is_open:
		var local := to_local(from)
		_swing = 1.0 if local.z > 0.0 else -1.0
	is_open = not is_open
	Sfx.play("door", 0.8)
	return true


func _physics_process(delta: float) -> void:
	if kind == "sliding":
		# Automatik: offen, solange eine Figur oder ein Fahrzeug im Bereich steht
		var near := false
		for n in get_tree().get_nodes_in_group("door_sensor"):
			var p: Vector3 = (n as Node3D).global_position
			if absf(p.x - _sensor_center.x) < 2.2 and absf(p.z - _sensor_center.z) < 2.6 and n.visible:
				near = true
				break
		is_open = near and not locked
	var target := 1.0 if is_open else 0.0
	var speed := 1.6 if kind == "sliding" else 1.8
	if is_equal_approx(_amount, target):
		return
	_amount = move_toward(_amount, target, delta * speed)
	var t := ease(_amount, -1.8)
	if kind == "sliding":
		for i in _leaves.size():
			var side := -1.0 if i == 0 else 1.0
			_leaves[i].position.x = side * (width / 4.0 + t * width / 2.0 * 0.95)
	else:
		_leaves[0].rotation.y = _swing * t * deg_to_rad(95.0)
