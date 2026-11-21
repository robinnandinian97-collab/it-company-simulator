class_name VanDoor
extends Node3D
## Hecktür eines Werkstattfahrzeugs (Phase 9): „Laderaum betreten“ – nur, wenn das Fahrzeug steht.
## Hängt am Fahrzeug (Kind des CompanyVehicle); die Fahrzeugfront ist lokal +Z, die Hecktür also bei −Z.

var vehicle: CompanyVehicle
var world: Node


static func attach(v: CompanyVehicle, w: Node) -> VanDoor:
	var d := VanDoor.new()
	d.name = "Hecktuer"
	d.vehicle = v
	d.world = w
	d.position = Vector3(0, 1.0, -float(v.def.length) / 2.0 - 0.25)
	v.add_child(d)
	d.add_to_group("interactable")
	return d


func interact_point() -> Vector3:
	return global_position


func interact_reach() -> float:
	return 1.8


func interact_prompt(_player: Node) -> String:
	if vehicle.speed_kmh() > 2.0:
		return "Fahrzeug rollt noch"
	return "Laderaum betreten (mobile Werkstatt, %s)" % vehicle.plate


func accepts_drop() -> bool:
	return true


func interact() -> void:
	if vehicle.speed_kmh() <= 2.0:
		world.enter_workshop(vehicle)
