class_name CustomerSite
extends Node3D
## Kundenbesuch an der Haustür (Phase 8):
##   Fahrzeug parken → aussteigen → zum Hauseingang gehen → klingeln (E) → der Kunde öffnet die Tür →
##   Kundendialog (world_main/VisitDialog) → Auftrag starten (Kern: field/fieldservice.beginVisit).
## Je Kundengrundstück eine Instanz am Eingang der Weltdaten (city.plots[].entrance). Türstil nach Gebäudetyp
## (Büro/Firmensitz: Glastür, Laden: Ladentür mit Schaufenster, Lager: Stahltür neben dem Rolltor); die Kundenfigur
## sieht je Kunde anders aus (Farben, Größe, Frisur, Brille – fest aus der Kunden-ID abgeleitet).

signal visit_ready(site: CustomerSite)

enum State { IDLE, RINGING, OPENING, OPEN, CLOSING }

const DOOR_W := 1.2
const DOOR_H := 2.2
const LEAVE_DIST := 9.0

var customer_id := ""
var company := ""
var template := "buero"
var contact := ""
var state := State.IDLE
var dialog_open := false
## Tür: 0 = zu, 1 = offen
var amount := 0.0
var figure: Node3D
var _hinge: Node3D
var _chime: Label3D
var _wait := 0.0
var _limbs := {}
var _wave := 0.0


static func create(plot: Dictionary, kit: WorldKit) -> CustomerSite:
	var s := CustomerSite.new()
	s.customer_id = str(plot.customerId)
	s.company = str(plot.name)
	s.template = str(plot.template)
	s.name = "Kunde_%s" % s.customer_id
	var e: Dictionary = plot.entrance
	var inward := Vector2(float(plot.parking[0].dirX), float(plot.parking[0].dirZ))
	# lokales +Z zeigt aus dem Gebäude zur Straße (Benutzerseite)
	s.position = Vector3(float(e.x), 0, float(e.z))
	s.rotation.y = atan2(-inward.x, -inward.y)
	s._build(kit)
	s.add_to_group("interactable")
	return s


## ---------------------------------------------------------------- Aufbau
func _mat(color: Color, rough := 0.7, metal := 0.0, emit := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = rough
	m.metallic = metal
	if emit:
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = 1.5
	return m


func _box(size: Vector3, pos: Vector3, mat: Material, parent: Node3D = self) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	bm.material = mat
	mi.mesh = bm
	mi.position = pos
	parent.add_child(mi)
	return mi


func _build(kit: WorldKit) -> void:
	var frame_mat := kit.material("metal")
	var leaf_mat: Material
	match template:
		"laden":
			leaf_mat = _mat(Color("2c5d8f"), 0.5)
			# Schaufenster links neben der Tür, Fußleiste
			_box(Vector3(2.6, 1.7, 0.05), Vector3(-2.2, 1.35, 0.03), kit.material("glass_door"))
			_box(Vector3(2.7, 0.08, 0.1), Vector3(-2.2, 0.48, 0.05), frame_mat)
			_box(Vector3(2.7, 0.08, 0.1), Vector3(-2.2, 2.22, 0.05), frame_mat)
		"lager":
			leaf_mat = _mat(Color("8a9099"), 0.45, 0.6)
			# Rolltor rechts neben der Stahltür (Lamellen)
			_box(Vector3(3.6, 3.6, 0.06), Vector3(3.0, 1.8, 0.03), _mat(Color("b4b9bf"), 0.5, 0.5))
			for i in 18:
				_box(Vector3(3.6, 0.025, 0.08), Vector3(3.0, 0.1 + i * 0.2, 0.05), _mat(Color("9aa0a7"), 0.5, 0.5))
			_box(Vector3(0.6, 0.08, 0.35), Vector3(3.0, 3.75, 0.15), frame_mat)
		_:
			leaf_mat = kit.material("glass_door")
	# Türrahmen
	_box(Vector3(0.08, DOOR_H + 0.08, 0.12), Vector3(-DOOR_W / 2.0 - 0.04, (DOOR_H + 0.08) / 2.0, 0.04), frame_mat)
	_box(Vector3(0.08, DOOR_H + 0.08, 0.12), Vector3(DOOR_W / 2.0 + 0.04, (DOOR_H + 0.08) / 2.0, 0.04), frame_mat)
	_box(Vector3(DOOR_W + 0.16, 0.08, 0.12), Vector3(0, DOOR_H + 0.04, 0.04), frame_mat)
	# dunkle Türöffnung dahinter (Flur), sichtbar bei offener Tür
	_box(Vector3(DOOR_W, DOOR_H, 0.02), Vector3(0, DOOR_H / 2.0, -0.02), _mat(Color("1b1d22"), 1.0))
	# Türblatt an der linken Kante, öffnet nach außen
	_hinge = Node3D.new()
	_hinge.position = Vector3(-DOOR_W / 2.0, 0, 0.06)
	add_child(_hinge)
	_box(Vector3(DOOR_W - 0.02, DOOR_H - 0.02, 0.05), Vector3((DOOR_W - 0.02) / 2.0, DOOR_H / 2.0, 0), leaf_mat, _hinge)
	_box(Vector3(0.03, 0.4, 0.05), Vector3(DOOR_W - 0.14, 1.05, 0.05), kit.material("metal"), _hinge)
	# Fußmatte und Stufe
	_box(Vector3(1.6, 0.12, 0.9), Vector3(0, 0.06, 0.5), _mat(Color("6d6a64"), 0.9))
	_box(Vector3(0.9, 0.02, 0.6), Vector3(0, 0.13, 0.55), _mat(Color("3a332b"), 1.0))
	# Klingel mit Namensschild rechts der Tür
	_box(Vector3(0.12, 0.2, 0.03), Vector3(DOOR_W / 2.0 + 0.3, 1.25, 0.02), _mat(Color("c9ccd1"), 0.3, 0.8))
	_box(Vector3(0.04, 0.04, 0.02), Vector3(DOOR_W / 2.0 + 0.3, 1.2, 0.045), _mat(Color("ffd36b"), 0.4, 0.0, true))
	var plate := Label3D.new()
	plate.text = company
	plate.font_size = 14
	plate.pixel_size = 0.0025
	plate.width = 160
	plate.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	plate.modulate = Color(0.1, 0.1, 0.12)
	plate.position = Vector3(DOOR_W / 2.0 + 0.3, 1.31, 0.037)
	plate.visibility_range_end = 8.0
	add_child(plate)
	# Hausnummernleuchte über der Tür
	_box(Vector3(0.3, 0.06, 0.12), Vector3(0, DOOR_H + 0.22, 0.08), _mat(Color("fff1cf"), 0.4, 0.0, true))
	_chime = Label3D.new()
	_chime.text = "♪ Ding-Dong ♪"
	_chime.font_size = 48
	_chime.pixel_size = 0.006
	_chime.modulate = Color("ffe08a")
	_chime.outline_size = 10
	_chime.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_chime.position = Vector3(0, DOOR_H + 0.6, 0.6)
	_chime.visible = false
	add_child(_chime)
	_build_figure()


## Kundenfigur aus Grundkörpern; Aussehen fest aus der Kunden-ID
func _build_figure() -> void:
	var h := hash(customer_id)
	var pick := func(list: Array, k: int) -> Variant: return list[absi(h >> k) % list.size()]
	var shirt: Color = pick.call([Color("c0504d"), Color("4f81bd"), Color("9bbb59"), Color("8064a2"), Color("f79646"), Color("e6e1d6"), Color("2c3e50"), Color("d4a017")], 0)
	var pants: Color = pick.call([Color("2b3138"), Color("3d4f6e"), Color("5a4a3a"), Color("1e1e1e"), Color("6b6f73")], 3)
	var skin: Color = pick.call([Color("f1c9a5"), Color("e0b392"), Color("c68863"), Color("8d5524"), Color("ffdbac")], 6)
	var hair: Color = pick.call([Color("2b1d14"), Color("6a4e2e"), Color("b8915c"), Color("9e9e9e"), Color("1a1a1a"), Color("a0522d")], 9)
	var tall: float = pick.call([0.94, 0.97, 1.0, 1.03, 1.06], 12)
	var long_hair: bool = (absi(h >> 15) % 2) == 0
	var glasses: bool = (absi(h >> 17) % 3) == 0
	figure = Node3D.new()
	figure.name = "Kunde"
	figure.scale = Vector3.ONE * tall
	figure.position = Vector3(0, 0.12, -0.2)
	figure.visible = false
	add_child(figure)
	var part := func(mesh: Mesh, color: Color, pos: Vector3, parent: Node3D) -> MeshInstance3D:
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = _mat(color, 0.8)
		mi.position = pos
		parent.add_child(mi)
		return mi
	var torso := CapsuleMesh.new()
	torso.radius = 0.21
	torso.height = 0.7
	part.call(torso, shirt, Vector3(0, 1.22, 0), figure)
	var head := SphereMesh.new()
	head.radius = 0.13
	head.height = 0.27
	part.call(head, skin, Vector3(0, 1.7, 0), figure)
	var hair_m := SphereMesh.new()
	hair_m.radius = 0.137
	hair_m.height = 0.17 if not long_hair else 0.3
	part.call(hair_m, hair, Vector3(0, 1.77 if not long_hair else 1.71, -0.015), figure)
	if glasses:
		var g := BoxMesh.new()
		g.size = Vector3(0.2, 0.035, 0.02)
		part.call(g, Color("1a1a1a"), Vector3(0, 1.72, 0.125), figure)
	for side in [-1.0, 1.0]:
		var leg := Node3D.new()
		leg.position = Vector3(side * 0.1, 0.9, 0)
		figure.add_child(leg)
		var lm := CapsuleMesh.new()
		lm.radius = 0.085
		lm.height = 0.86
		part.call(lm, pants, Vector3(0, -0.43, 0), leg)
		var arm := Node3D.new()
		arm.position = Vector3(side * 0.28, 1.48, 0)
		figure.add_child(arm)
		var am := CapsuleMesh.new()
		am.radius = 0.065
		am.height = 0.62
		part.call(am, shirt, Vector3(0, -0.31, 0), arm)
		var hand := SphereMesh.new()
		hand.radius = 0.055
		hand.height = 0.11
		part.call(hand, skin, Vector3(0, -0.64, 0), arm)
		_limbs["arm_r" if side > 0 else "arm_l"] = arm


## ---------------------------------------------------------------- Bedienung
func interact_point() -> Vector3:
	return to_global(Vector3(DOOR_W / 2.0 + 0.3, 1.2, 0.1))


func interact_reach() -> float:
	return 2.2


func interact_prompt(_player: Node) -> String:
	match state:
		State.RINGING, State.OPENING:
			return "Es hat geklingelt – einen Moment …"
		State.OPEN:
			return "Mit %s sprechen" % (contact if contact != "" else "dem Kunden")
	return "Klingeln – %s" % company


## Klingeln geht auch mit dem Kundengerät in der Hand (Rückgabe, Phase 9)
func accepts_drop() -> bool:
	return true


## E an der Klingel bzw. an der offenen Tür
func interact() -> void:
	if state == State.IDLE or state == State.CLOSING:
		ring()
	elif state == State.OPEN and not dialog_open:
		visit_ready.emit(self)


func ring() -> void:
	state = State.RINGING
	_chime.visible = true
	# Wartezeit je Kunde (1,5–3 s): mancher braucht länger zur Tür
	_wait = 1.5 + float(absi(hash(customer_id)) % 16) / 10.0


func is_open() -> bool:
	return state == State.OPEN and amount > 0.95


func _process(delta: float) -> void:
	match state:
		State.RINGING:
			_wait -= delta
			if _wait < _wait_half():
				_chime.visible = false
			if _wait <= 0.0:
				state = State.OPENING
		State.OPENING:
			amount = minf(1.0, amount + delta * 1.4)
			if amount > 0.35:
				figure.visible = true
				figure.position.z = lerpf(-0.2, 0.45, clampf((amount - 0.35) / 0.65, 0.0, 1.0))
			if amount >= 1.0:
				state = State.OPEN
				_wave = 1.2
				visit_ready.emit(self)
		State.OPEN:
			if not dialog_open and _player_distance() > LEAVE_DIST:
				state = State.CLOSING
		State.CLOSING:
			figure.position.z = move_toward(figure.position.z, -0.2, delta * 1.5)
			if figure.position.z <= -0.15:
				figure.visible = false
				amount = maxf(0.0, amount - delta * 1.2)
				if amount <= 0.0:
					state = State.IDLE
	_hinge.rotation.y = -ease(amount, -1.8) * deg_to_rad(100.0)
	# Begrüßung: kurz winken, sonst ruhig stehen
	if _wave > 0.0:
		_wave -= delta
		_limbs.arm_r.rotation.z = lerpf(_limbs.arm_r.rotation.z, 2.6 + sin(_wave * 14.0) * 0.3, 0.3)
	else:
		_limbs.arm_r.rotation.z = lerpf(_limbs.arm_r.rotation.z, 0.0, 0.15)


func _wait_half() -> float:
	return 0.6


func _player_distance() -> float:
	var players := get_tree().get_nodes_in_group("player")
	if players.is_empty():
		return INF
	var p: Vector3 = (players[0] as Node3D).global_position
	return Vector2(p.x - global_position.x, p.z - global_position.z).length()


## Gespräch beendet (Dialog geschlossen); die Tür schließt, sobald man sich entfernt
func end_dialog() -> void:
	dialog_open = false
