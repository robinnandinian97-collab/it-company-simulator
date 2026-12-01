class_name Interior
extends RefCounted
## Einrichtung des Firmengebäudes (Phase 10): Empfang, Hauptbüro, PC-Werkstatt, Netzwerk-Labor, Serverraum, Flur und
## Anbau-Räume. Alles aus Quadern über den Baukasten (gebündelt je Material → wenige Draw Calls) mit Kollision.
## Laufwege der Begehbarkeitsprüfung (Eingang, Türen, Labor, Anbau) bleiben frei; die Kartons der Werkstatt und
## des Empfangs stehen weiterhin an ihren Plätzen.
##
## Ausrichtung: `user` = Richtung, in der die Benutzerseite liegt (Vector2(0, 1) = +Z/Norden).

var b: WorldBuilder
var kit: WorldKit
var items := 0


func _init(builder: WorldBuilder) -> void:
	b = builder
	kit = builder.kit


func _box(key: String, x0: float, y0: float, z0: float, x1: float, y1: float, z1: float) -> void:
	kit.box(key, minf(x0, x1), y0, minf(z0, z1), maxf(x0, x1), y1, maxf(z0, z1), false)


## Quader relativ zu einem Mittelpunkt mit Benutzerrichtung: (a = quer, u = Richtung Benutzer)
func _rel(key: String, c: Vector2, user: Vector2, a0: float, a1: float, u0: float, u1: float, y0: float, y1: float) -> void:
	var side := Vector2(user.y, -user.x)
	var p0 := c + side * a0 + user * u0
	var p1 := c + side * a1 + user * u1
	_box(key, p0.x, y0, p0.y, p1.x, y1, p1.y)


func _solid(c: Vector2, user: Vector2, w: float, d: float, h: float) -> void:
	var ext := Vector2(absf(user.y) * w + absf(user.x) * d, absf(user.x) * w + absf(user.y) * d) / 2.0
	b._collider(c.x - ext.x, 0.0, c.y - ext.y, c.x + ext.x, h, c.y + ext.y)


## ---------------------------------------------------------------- Möbel
func desk(c: Vector2, user: Vector2, w := 1.6, d := 0.8, with_pc := true, top := "furn_white") -> void:
	_rel(top, c, user, -w / 2.0, w / 2.0, -d / 2.0, d / 2.0, 0.72, 0.75)
	for s in [-1.0, 1.0]:
		_rel("furn_metal", c, user, s * (w / 2.0 - 0.06) - 0.025, s * (w / 2.0 - 0.06) + 0.025, -d / 2.0 + 0.05, d / 2.0 - 0.05, 0.0, 0.72)
	_rel("furn_dark", c, user, -w / 2.0 + 0.1, w / 2.0 - 0.1, -d / 2.0 + 0.04, -d / 2.0 + 0.06, 0.4, 0.72)
	if with_pc:
		# Monitor mit Fuß, Tastatur, Maus, Tower unter dem Tisch
		_rel("furn_dark", c, user, -0.06, 0.06, -d / 2.0 + 0.12, -d / 2.0 + 0.22, 0.75, 0.9)
		_rel("furn_dark", c, user, -0.31, 0.31, -d / 2.0 + 0.14, -d / 2.0 + 0.17, 0.88, 1.24)
		_rel("screen", c, user, -0.29, 0.29, -d / 2.0 + 0.17, -d / 2.0 + 0.175, 0.9, 1.22)
		_rel("furn_dark", c, user, -0.22, 0.22, 0.02, 0.17, 0.75, 0.77)
		_rel("furn_dark", c, user, 0.3, 0.36, 0.05, 0.13, 0.75, 0.78)
		_rel("furn_dark", c, user, w / 2.0 - 0.35, w / 2.0 - 0.15, -d / 2.0 + 0.1, -d / 2.0 + 0.55, 0.0, 0.45)
	_solid(c, user, w, d, 0.75)
	items += 1


func chair(c: Vector2, user: Vector2, fabric := "furn_fabric:3f4c5f") -> void:
	# Bürostuhl: Fuß, Sitz, Lehne (Lehne auf der Benutzerseite)
	_rel("furn_dark", c, user, -0.28, 0.28, -0.28, 0.28, 0.06, 0.1)
	_rel("furn_metal", c, user, -0.03, 0.03, -0.03, 0.03, 0.1, 0.44)
	_rel(fabric, c, user, -0.24, 0.24, -0.24, 0.24, 0.44, 0.52)
	_rel(fabric, c, user, -0.23, 0.23, 0.2, 0.27, 0.55, 1.05)
	items += 1


func plant(c: Vector2, size := 1.0) -> void:
	_box("pot", c.x - 0.2 * size, 0.0, c.y - 0.2 * size, c.x + 0.2 * size, 0.42 * size, c.y + 0.2 * size)
	_box("leaf", c.x - 0.28 * size, 0.42 * size, c.y - 0.28 * size, c.x + 0.28 * size, 1.05 * size, c.y + 0.28 * size)
	_box("leaf", c.x - 0.18 * size, 1.05 * size, c.y - 0.18 * size, c.x + 0.18 * size, 1.35 * size, c.y + 0.18 * size)
	b._collider(c.x - 0.22, 0.0, c.y - 0.22, c.x + 0.22, 1.0, c.y + 0.22)
	items += 1


func shelf(c: Vector2, user: Vector2, w := 1.2, d := 0.45, h := 1.9, cartons := true) -> void:
	for s in [-1.0, 1.0]:
		for t in [-1.0, 1.0]:
			_rel("furn_metal", c, user, s * w / 2.0 - 0.02, s * w / 2.0 + 0.02, t * d / 2.0 - 0.02, t * d / 2.0 + 0.02, 0.0, h)
	for k in 4:
		var y := 0.12 + k * (h - 0.2) / 3.0
		_rel("furn_metal", c, user, -w / 2.0, w / 2.0, -d / 2.0, d / 2.0, y, y + 0.025)
		if cartons and k < 3:
			var x := -w / 2.0 + 0.06
			var i := 0
			while x < w / 2.0 - 0.3:
				var bw := 0.22 + float((items * 7 + k * 3 + i * 5) % 5) * 0.04
				var bh := 0.16 + float((items * 3 + i * 7 + k) % 4) * 0.05
				_rel("carton", c, user, x, x + bw, -d / 2.0 + 0.05, d / 2.0 - 0.05, y + 0.025, y + 0.025 + bh)
				x += bw + 0.05
				i += 1
	_solid(c, user, w, d, h)
	items += 1


func rack(c: Vector2, user: Vector2, h := 2.0) -> void:
	# 19"-Schrank mit Geräten und Status-LEDs auf der Front (Benutzerseite)
	_rel("furn_dark", c, user, -0.3, 0.3, -0.5, 0.5, 0.0, h)
	for k in 9:
		var y := 0.25 + k * 0.18
		_rel("furn_metal" if k % 3 == 0 else "trim", c, user, -0.24, 0.24, 0.5, 0.52, y, y + 0.12)
		_rel("led_green", c, user, -0.2 + float(k % 4) * 0.03, -0.18 + float(k % 4) * 0.03, 0.52, 0.53, y + 0.05, y + 0.07)
	_solid(c, user, 0.6, 1.0, h)
	items += 1


func workbench(c: Vector2, user: Vector2, w := 3.0, d := 0.8) -> void:
	_rel("furn_wood", c, user, -w / 2.0, w / 2.0, -d / 2.0, d / 2.0, 0.86, 0.9)
	_rel("trim_light", c, user, -w / 2.0 + 0.15, w / 2.0 - 0.15, -d / 2.0 + 0.1, d / 2.0 - 0.08, 0.9, 0.905)
	for s in [-1.0, 1.0]:
		for t in [-1.0, 1.0]:
			_rel("furn_dark", c, user, s * (w / 2.0 - 0.05) - 0.03, s * (w / 2.0 - 0.05) + 0.03, t * (d / 2.0 - 0.05) - 0.03, t * (d / 2.0 - 0.05) + 0.03, 0.0, 0.86)
	_rel("furn_metal", c, user, w / 2.0 - 0.6, w / 2.0 - 0.1, -d / 2.0 + 0.05, d / 2.0 - 0.05, 0.3, 0.85)
	# Lochwand mit Werkzeug darüber (an der Wand hinter der Bank)
	_rel("furn_wood", c, user, -w / 2.0 + 0.2, w / 2.0 - 0.2, -d / 2.0 - 0.02, -d / 2.0, 1.15, 1.85)
	for k in 8:
		var a := -w / 2.0 + 0.45 + k * (w - 0.9) / 7.0
		_rel(["trim", "furn_metal", "furn_dark"][k % 3], c, user, a - 0.02, a + 0.02, -d / 2.0 + 0.0, -d / 2.0 + 0.03, 1.35, 1.6 + float(k % 3) * 0.06)
	# Prüfgerät und offener PC auf der Bank
	_rel("furn_dark", c, user, -w / 2.0 + 0.3, -w / 2.0 + 0.55, -0.2, 0.25, 0.9, 1.35)
	_rel("screen", c, user, -0.4, 0.15, -d / 2.0 + 0.12, -d / 2.0 + 0.125, 1.0, 1.32)
	_solid(c, user, w, d, 0.9)
	items += 1


func sofa(c: Vector2, user: Vector2, w := 1.8, fabric := "furn_fabric:4a5568") -> void:
	_rel(fabric, c, user, -w / 2.0, w / 2.0, -0.4, 0.4, 0.15, 0.45)
	_rel(fabric, c, user, -w / 2.0, w / 2.0, -0.42, -0.22, 0.45, 0.9)
	# Armlehnen
	_rel(fabric, c, user, -w / 2.0, -w / 2.0 + 0.14, -0.4, 0.4, 0.45, 0.65)
	_rel(fabric, c, user, w / 2.0 - 0.14, w / 2.0, -0.4, 0.4, 0.45, 0.65)
	_rel("furn_dark", c, user, -w / 2.0, w / 2.0, -0.4, 0.4, 0.0, 0.15)
	_solid(c, user, w, 0.84, 0.9)
	items += 1


func table(c: Vector2, w: float, d: float, top := "furn_wood") -> void:
	_box(top, c.x - w / 2.0, 0.72, c.y - d / 2.0, c.x + w / 2.0, 0.76, c.y + d / 2.0)
	for s in [-1.0, 1.0]:
		for t in [-1.0, 1.0]:
			_box("furn_metal", c.x + s * (w / 2.0 - 0.08) - 0.025, 0.0, c.y + t * (d / 2.0 - 0.08) - 0.025, c.x + s * (w / 2.0 - 0.08) + 0.025, 0.72, c.y + t * (d / 2.0 - 0.08) + 0.025)
	b._collider(c.x - w / 2.0, 0.0, c.y - d / 2.0, c.x + w / 2.0, 0.76, c.y + d / 2.0)
	items += 1


func board(c: Vector2, user: Vector2, w: float) -> void:
	# Whiteboard an der Wand (Benutzerseite = Raum)
	_rel("furn_metal", c, user, -w / 2.0 - 0.03, w / 2.0 + 0.03, 0.0, 0.03, 0.95, 2.05)
	_rel("furn_white", c, user, -w / 2.0, w / 2.0, 0.03, 0.04, 1.0, 2.0)
	items += 1


## ---------------------------------------------------------------- Räume
const N := Vector2(0, 1)
const S := Vector2(0, -1)
const E := Vector2(1, 0)
const W := Vector2(-1, 0)


## stamm = false: Das Stammgebäude kommt aus dem Export des Hauptspiels (CompanyInterior, G4) – dann wird nur der
## Anbau möbliert. anbau = false: Die Anbau-Ausstattung kommt nach Spielstand aus dem Export (Annex, G4b).
func furnish(stamm := true, anbau := true) -> int:
	if stamm:
		_furnish_stamm()
	if anbau:
		_furnish_anbau()
	return items


func _furnish_stamm() -> void:
	var V := func(x: float, z: float) -> Vector2: return Vector2(x, z)
	# Empfang (x 0–9, z 0–7): Theke rechts, Wartebereich Ostwand; Wege Eingang (x 4,5), Westwand und Südfenster frei
	desk(V.call(7.4, 3.8), N, 2.4, 0.8, true, "furn_wood")
	_box("furn_white", 6.2, 0.0, 3.36, 8.6, 1.08, 3.42)
	_box("furn_wood", 6.15, 1.05, 3.3, 8.65, 1.1, 3.55)
	_solid(V.call(7.4, 3.45), S, 2.5, 0.25, 1.1)
	chair(V.call(7.4, 4.75), N)
	sofa(V.call(8.4, 1.6), W, 1.6)
	table(V.call(7.3, 1.6), 0.6, 0.6)
	plant(V.call(8.45, 6.45))
	plant(V.call(0.45, 0.45), 0.9)
	board(V.call(2.6, 6.88), S, 1.8)
	# Hauptbüro (x 0–13, z 9,5–16,5): zwei Arbeitsplatzreihen, Mittelgang bei der Tür (x 6,5) frei
	for x in [2.1, 4.1, 8.9, 10.9]:
		for z in [12.0, 14.7]:
			desk(V.call(x, z), N, 1.6, 0.8)
			chair(V.call(x, z + 0.85), N)
	shelf(V.call(0.35, 11.0), E, 1.2, 0.45, 1.9)
	plant(V.call(0.5, 16.0))
	plant(V.call(12.5, 16.0))
	board(V.call(6.5, 16.38), S, 2.2)
	# PC-Werkstatt (x 13–24, z 9,5–16,5): Werkbänke an der Nordwand, Regale an der Ostwand (Tür zum Anbau frei)
	workbench(V.call(15.6, 15.95), S, 3.0, 0.8)
	workbench(V.call(19.4, 15.95), S, 3.0, 0.8)
	chair(V.call(15.6, 15.0), S, "furn_fabric:2b3138")
	chair(V.call(19.4, 15.0), S, "furn_fabric:2b3138")
	shelf(V.call(23.65, 10.9), W, 1.4, 0.5, 2.0)
	shelf(V.call(23.65, 12.5), W, 1.4, 0.5, 2.0)
	# Netzwerk-Labor (x 9–17, z 0–7): Labortische an der Südwand, Rack, Whiteboard; Weg zur Tür (x 12–14) frei
	for x in [10.5, 15.5]:
		desk(V.call(x, 0.75), N, 2.0, 0.8)
		_box("furn_dark", x - 0.7, 0.75, 0.6, x - 0.25, 0.8, 0.95)
		_box("led_green", x - 0.65, 0.78, 0.94, x - 0.3, 0.79, 0.955)
		chair(V.call(x, 1.65), N)
	rack(V.call(16.35, 5.4), W)
	board(V.call(9.15, 4.0), E, 2.0)
	# Serverraum (x 17–24, z 0–7): Rackreihe an der Südwand, Klimagerät, USV; Türen frei
	for k in 7:
		rack(V.call(17.7 + k * 0.62, 0.65), N)
	_box("furn_white", 17.15, 1.4, 3.6, 17.45, 2.4, 5.4)
	b._collider(17.1, 1.4, 3.6, 17.5, 2.4, 5.4)
	_box("furn_dark", 23.2, 0.0, 3.0, 23.8, 1.0, 3.8)
	b._collider(23.2, 0.0, 3.0, 23.8, 1.0, 3.8)
	# Flur: Pflanzen an den Glaswänden
	plant(V.call(2.0, 9.1), 0.9)
	plant(V.call(16.0, 7.45), 0.9)


func _furnish_anbau() -> void:
	var V := func(x: float, z: float) -> Vector2: return Vector2(x, z)
	# Anbau: Besprechung, Schulung, Serverraum 2, Werkstatt 2, Lager, Mitarbeiterbüro
	table(V.call(30.25, 3.0), 2.4, 1.1)
	for x in [29.5, 30.25, 31.0]:
		chair(V.call(x, 1.95), S)
		chair(V.call(x, 4.05), N)
	board(V.call(30.25, 0.12), N, 2.0)
	for x in [33.0, 35.1]:
		for z in [1.6, 3.4]:
			desk(V.call(x, z), N, 1.2, 0.6)
			chair(V.call(x, z + 0.7), N)
	for k in 6:
		rack(V.call(26.6, 0.9 + k * 0.7), W)
	workbench(V.call(26.7, 15.95), S, 3.2, 0.8)
	for z in [10.9, 12.4, 13.9, 15.4]:
		shelf(V.call(29.35, z), E, 1.4, 0.5, 2.0)
		shelf(V.call(32.15, z), W, 1.4, 0.5, 2.0)
	for p in [[33.4, 13.0], [35.1, 13.0], [33.4, 15.3], [35.1, 15.3]]:
		desk(V.call(p[0], p[1]), N, 1.4, 0.7)
		chair(V.call(p[0], p[1] + 0.75), N)
