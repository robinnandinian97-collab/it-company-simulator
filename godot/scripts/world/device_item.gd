class_name DeviceItem
extends Carriable
## Kundengerät zum Tragen (Phase 9): Notebook, Desktop-PC oder Drucker eines Außendienstauftrags.
## Wo das Gerät „ist“, entscheidet der Kern (onsite.deviceAt) – dieses Objekt ist nur die Darstellung in der Hand.

var ticket_id := ""
var device_type := "laptop"


static func make_device(ticket: String, type: String, text: String) -> DeviceItem:
	var d := DeviceItem.new()
	d.ticket_id = ticket
	d.device_type = type
	d.label = text
	d.mass = 4.0
	var size := {"laptop": Vector3(0.36, 0.05, 0.26), "desktop": Vector3(0.22, 0.46, 0.46), "printer": Vector3(0.46, 0.3, 0.4)}.get(type, Vector3(0.36, 0.05, 0.26)) as Vector3
	d.half_height = size.y / 2.0
	var shape := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	shape.shape = bs
	d.add_child(shape)
	var m := model(type)
	m.position.y = -size.y / 2.0
	d.add_child(m)
	d.add_to_group("interactable")
	return d


func interact_prompt(_player: Node) -> String:
	return "%s aufheben" % label


static func _mat(c: Color, rough := 0.6, metal := 0.0, emit := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = rough
	m.metallic = metal
	if emit > 0.0:
		m.emission_enabled = true
		m.emission = c
		m.emission_energy_multiplier = emit
	return m


static func _b(size: Vector3, pos: Vector3, m: Material, parent: Node3D) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	mi.mesh = bm
	mi.material_override = m
	mi.position = pos
	parent.add_child(mi)


## Modell (Ursprung = Unterseite Mitte)
static func model(type: String) -> Node3D:
	var g := Node3D.new()
	g.name = "Geraet_%s" % type
	match type:
		"desktop":
			_b(Vector3(0.21, 0.44, 0.45), Vector3(0, 0.22, 0), _mat(Color("1b1d21"), 0.5), g)
			_b(Vector3(0.19, 0.4, 0.01), Vector3(0, 0.22, 0.226), _mat(Color("30353d"), 0.4, 0.6), g)
			_b(Vector3(0.012, 0.012, 0.004), Vector3(0, 0.4, 0.232), _mat(Color("3b8cff"), 0.3, 0.0, 2.0), g)
		"printer":
			_b(Vector3(0.44, 0.22, 0.38), Vector3(0, 0.11, 0), _mat(Color("eceeef"), 0.5), g)
			_b(Vector3(0.42, 0.05, 0.32), Vector3(0, 0.245, -0.02), _mat(Color("5d636c"), 0.6), g)
			_b(Vector3(0.3, 0.012, 0.12), Vector3(0, 0.16, 0.19), _mat(Color("17191c"), 0.55), g)
		_:
			_b(Vector3(0.34, 0.02, 0.24), Vector3(0, 0.01, 0), _mat(Color("2a2d33"), 0.5), g)
			_b(Vector3(0.34, 0.012, 0.24), Vector3(0, 0.026, 0), _mat(Color("8e959e"), 0.35, 0.7), g)
			_b(Vector3(0.06, 0.004, 0.012), Vector3(0, 0.034, 0.06), _mat(Color("c8ccd2"), 0.3, 0.9), g)
	return g
