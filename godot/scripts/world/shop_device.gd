class_name ShopDevice
extends Carriable
## G12 · Kundengerät aus der Geräteannahme am Empfang (Werkstatt-Reparatur wie im Hauptspiel, src/world/rooms/devices.ts):
## liegt an der Theke, wird getragen, auf den Montageplatz gestellt und nach der Reparatur zurück zum Empfang gebracht.
## Wo das Gerät liegt, speichert der Kern (store.setItemLocation); Status und Regeln stehen in src/systems/repair.
## F zeigt die Gerätekarte (wie „Untersuchen“ im Hauptspiel).

var device_id := ""
var device_type := "laptop"
var open_card: Callable


static func make_shop(id: String, type: String, text: String) -> ShopDevice:
	var d := ShopDevice.new()
	d.name = "Kundengeraet_" + id
	d.device_id = id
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
	var m := DeviceItem.model(type)
	m.position.y = -size.y / 2.0
	d.add_child(m)
	d.add_to_group("interactable")
	return d


func secondary_prompt() -> String:
	return "Gerätekarte" if open_card.is_valid() else ""


func secondary() -> void:
	if open_card.is_valid():
		open_card.call(device_id)
