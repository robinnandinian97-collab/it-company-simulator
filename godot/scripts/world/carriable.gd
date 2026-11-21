class_name Carriable
extends RigidBody3D
## Tragbarer Gegenstand (Phase 5): mit E aufheben, tragen, mit E ablegen. Rein physisch/visuell – Lagerbestände und
## Geräte bleiben Sache des Spielkerns (Anbindung an Lieferungen und Kundengeräte in späteren Phasen).

var label := "Karton"
var half_height := 0.2


static func make(text: String, size: Vector3, color: Color) -> Carriable:
	var c := Carriable.new()
	c.label = text
	c.half_height = size.y / 2.0
	c.mass = 6.0
	var shape := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	shape.shape = bs
	c.add_child(shape)
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = 0.9
	bm.material = m
	mi.mesh = bm
	c.add_child(mi)
	# Klebeband oben
	var tape := MeshInstance3D.new()
	var tm := BoxMesh.new()
	tm.size = Vector3(size.x * 0.18, 0.005, size.z * 1.002)
	var tmat := StandardMaterial3D.new()
	tmat.albedo_color = Color("c9b48a")
	tm.material = tmat
	tape.mesh = tm
	tape.position.y = size.y / 2.0 + 0.002
	c.add_child(tape)
	c.add_to_group("interactable")
	return c


func interact_prompt(_player: Node) -> String:
	return "%s aufheben" % label


func set_carried(on: bool) -> void:
	freeze = on
	for ch in get_children():
		if ch is CollisionShape3D:
			ch.disabled = on
	if on:
		remove_from_group("interactable")
	else:
		add_to_group("interactable")
		linear_velocity = Vector3.ZERO
		angular_velocity = Vector3.ZERO
