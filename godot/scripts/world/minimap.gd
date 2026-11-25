class_name Minimap
extends Control
## Minikarte (Phase 7): 2D gezeichnet (kein zweites 3D-Rendering) – Straßen, Firmengelände, Kundengrundstücke,
## Route, Ziel und eigene Position. Klein: in Fahrtrichtung ausgerichtet (unten rechts). Groß (Taste M): ganze Stadt.

var city: Dictionary
var building: Dictionary
var center := Vector2.ZERO        ## Weltposition (x, z) in der Bildmitte
var heading := Vector2(0, -1)     ## Blickrichtung in der Welt (x, z)
var route := PackedVector2Array()
var target := ""                  ## Kunden-ID oder 'office'
var targets: Array = []           ## alle aktuellen Ziele
var big := false
## G5a: Klick auf den großen Stadtplan → Weltposition (x, z)
signal point_picked(world: Vector2)
var _big_origin := Vector2.ZERO
var _big_scale := 1.0
var _big_center := Vector2.ZERO
var meters_px := 0.55             ## Maßstab der kleinen Karte (Pixel je Meter)
var _font: Font


func _ready() -> void:
	_font = ThemeDB.fallback_font
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func set_big(on: bool) -> void:
	big = on
	mouse_filter = Control.MOUSE_FILTER_STOP if on else Control.MOUSE_FILTER_IGNORE
	queue_redraw()


## Bildschirm → Welt auf dem großen Stadtplan (Umkehrung von _to_screen mit fwd = (0, 1))
func screen_to_world(sp: Vector2) -> Vector2:
	var rel := (sp - _big_origin) / _big_scale
	# _to_screen: x = rel.dot(rgt), y = -rel.dot(fwd) mit fwd = (0, 1), rgt = (-1, 0)
	return _big_center + Vector2(-rel.x, -rel.y)


func world_to_screen_big(p: Vector2) -> Vector2:
	return _to_screen_c(p, _big_origin, _big_scale, Vector2(0, 1), _big_center)


func _to_screen_c(p: Vector2, origin: Vector2, scale: float, fwd: Vector2, c: Vector2) -> Vector2:
	var rel := p - c
	var rgt := Vector2(-fwd.y, fwd.x)
	return origin + Vector2(rel.dot(rgt), -rel.dot(fwd)) * scale


func _gui_input(event: InputEvent) -> void:
	if big and event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		point_picked.emit(screen_to_world(event.position))
		accept_event()


## Welt → Bildschirm. Klein: Fahrtrichtung nach oben (rechts in der Welt = rechts auf der Karte); groß: feste Ausrichtung
func _to_screen(p: Vector2, origin: Vector2, scale: float, fwd: Vector2) -> Vector2:
	var rel := p - center
	var rgt := Vector2(-fwd.y, fwd.x)
	return origin + Vector2(rel.dot(rgt), -rel.dot(fwd)) * scale


func _draw() -> void:
	if city.is_empty():
		return
	var size_px := Vector2(260, 260)
	var origin: Vector2
	var scale: float
	var fwd: Vector2
	if big:
		var vp := get_viewport_rect().size
		size_px = vp - Vector2(120, 120)
		var b: Dictionary = city.bounds
		var w := float(b.maxX) - float(b.minX)
		var h := float(b.maxZ) - float(b.minZ)
		fwd = Vector2(0, 1)
		scale = minf(size_px.x / w, size_px.y / h)
		var saved := center
		center = Vector2((float(b.minX) + float(b.maxX)) / 2.0, (float(b.minZ) + float(b.maxZ)) / 2.0)
		origin = vp / 2.0 + Vector2(0, 20)
		_big_origin = origin
		_big_scale = scale
		_big_center = center
		draw_rect(Rect2(origin - size_px / 2.0 - Vector2(10, 10), size_px + Vector2(20, 20)), Color(0.07, 0.09, 0.12, 0.92))
		_draw_map(origin, scale, fwd, saved)
		center = saved
		draw_string(_font, origin - size_px / 2.0 + Vector2(4, 18), "Stadtplan · Linksklick setzt das Ziel · N Auftragsziel · M/Esc schließen", HORIZONTAL_ALIGNMENT_LEFT, -1, 16, Color(1, 1, 1, 0.8))
		return
	var vp2 := get_viewport_rect().size
	origin = Vector2(vp2.x - size_px.x / 2.0 - 16.0, vp2.y - size_px.y / 2.0 - 16.0)
	scale = meters_px
	fwd = heading.normalized() if heading.length() > 0.01 else Vector2(0, -1)
	draw_circle(origin, size_px.x / 2.0 + 4.0, Color(0.05, 0.07, 0.1, 0.9))
	draw_circle(origin, size_px.x / 2.0, Color(0.12, 0.16, 0.13, 0.95))
	_draw_map(origin, scale, fwd, center, size_px.x / 2.0)


func _clip(p: Vector2, origin: Vector2, radius: float) -> bool:
	return radius <= 0.0 or p.distance_to(origin) <= radius


func _draw_map(origin: Vector2, scale: float, fwd: Vector2, me: Vector2, radius := 0.0) -> void:
	var road_w := maxf(2.0, float(city.roadWidth) * scale)
	# Grundstücke der Kunden (Ziele hervorgehoben) und Firmengelände
	for plot in city.plots:
		var r: Dictionary = plot.rect
		var col := Color("f2b134") if targets.has(str(plot.customerId)) else Color(0.45, 0.5, 0.55, 0.8)
		_poly_rect(r, origin, scale, fwd, radius, col)
	var fp: Dictionary = building.footprint
	_poly_rect({"minX": fp.minX, "maxX": fp.maxX, "minZ": float(building.grounds.lot.minZ), "maxZ": fp.maxZ}, origin, scale, fwd, radius, Color("3b8cff") if targets.has("office") else Color("2f5f9e"))
	# Straßen
	var nodes := {}
	for n in city.nodes:
		nodes[str(n.id)] = Vector2(n.x, n.z)
	for e in city.edges:
		var a := _to_screen(nodes[str(e.a)], origin, scale, fwd)
		var b := _to_screen(nodes[str(e.b)], origin, scale, fwd)
		if radius > 0.0 and not (_clip(a, origin, radius * 1.6) or _clip(b, origin, radius * 1.6) or _seg_near(a, b, origin, radius)):
			continue
		_line_clipped(a, b, Color(0.78, 0.8, 0.83), road_w, origin, radius)
	# Route
	if route.size() > 1:
		for i in range(1, route.size()):
			_line_clipped(_to_screen(route[i - 1], origin, scale, fwd), _to_screen(route[i], origin, scale, fwd), Color("2f8cff"), maxf(3.0, road_w * 0.55), origin, radius)
		var end := _to_screen(route[route.size() - 1], origin, scale, fwd)
		if _clip(end, origin, radius):
			draw_circle(end, 6.0, Color("ff4d4d"))
	# eigene Position: Pfeil in Blickrichtung
	var me_s := _to_screen(me, origin, scale, fwd)
	var dir_s := (_to_screen(me + heading.normalized() * 10.0, origin, scale, fwd) - me_s).normalized()
	var side := Vector2(-dir_s.y, dir_s.x)
	draw_colored_polygon(PackedVector2Array([me_s + dir_s * 11.0, me_s - dir_s * 7.0 + side * 7.0, me_s - dir_s * 3.0, me_s - dir_s * 7.0 - side * 7.0]), Color.WHITE)


func _seg_near(a: Vector2, b: Vector2, c: Vector2, r: float) -> bool:
	var ab := b - a
	var t := clampf((c - a).dot(ab) / maxf(ab.length_squared(), 1e-6), 0.0, 1.0)
	return (a + ab * t).distance_to(c) < r


## Linie, auf den Kreis der Minikarte beschnitten
func _line_clipped(a: Vector2, b: Vector2, col: Color, w: float, c: Vector2, r: float) -> void:
	if r <= 0.0:
		draw_line(a, b, col, w)
		return
	var ia := a.distance_to(c) <= r
	var ib := b.distance_to(c) <= r
	if ia and ib:
		draw_line(a, b, col, w)
		return
	# Schnittpunkte der Strecke mit dem Kreis
	var d := b - a
	var f := a - c
	var A := d.dot(d)
	var B := 2.0 * f.dot(d)
	var C := f.dot(f) - r * r
	var disc := B * B - 4.0 * A * C
	if disc < 0.0 or A < 1e-9:
		return
	var sq := sqrt(disc)
	var t1 := clampf((-B - sq) / (2.0 * A), 0.0, 1.0)
	var t2 := clampf((-B + sq) / (2.0 * A), 0.0, 1.0)
	if t2 - t1 > 1e-4:
		draw_line(a + d * t1, a + d * t2, col, w)


func _poly_rect(r: Dictionary, origin: Vector2, scale: float, fwd: Vector2, radius: float, col: Color) -> void:
	var pts := PackedVector2Array()
	for p in [Vector2(r.minX, r.minZ), Vector2(r.maxX, r.minZ), Vector2(r.maxX, r.maxZ), Vector2(r.minX, r.maxZ)]:
		pts.append(_to_screen(p, origin, scale, fwd))
	if radius > 0.0:
		var c := (pts[0] + pts[2]) / 2.0
		if c.distance_to(origin) > radius - 4.0:
			return
	draw_colored_polygon(pts, col)
