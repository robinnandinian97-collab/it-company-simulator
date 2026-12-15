class_name CityMesh
extends VegMesh
## Geometrie-Baukasten der Stadt (G6) auf Basis von VegMesh: Rechtecke, achsparallele und gedrehte Quader, Zylinder,
## Kugeln – mit Vertexfarbe (Tönung bzw. Zusatzdaten) und Tangente. UV in Metern (Welt-/Lokalmaß), Materialien
## projizieren meist triplanar.


## Viereck p0..p3 (gegen den Uhrzeigersinn von außen gesehen ist egal – Ausrichtung über n)
func quad4(p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, n: Vector3, col: Color, uv_rect := Rect2(0, 0, 1, 1), uv2 := Vector2.ZERO) -> void:
	var i := size()
	var t := (p1 - p0).normalized()
	vert(p0, n, Vector2(uv_rect.position.x, uv_rect.end.y), col, t)
	vert(p1, n, Vector2(uv_rect.end.x, uv_rect.end.y), col, t)
	vert(p2, n, Vector2(uv_rect.end.x, uv_rect.position.y), col, t)
	vert(p3, n, Vector2(uv_rect.position.x, uv_rect.position.y), col, t)
	if uv2 != Vector2.ZERO:
		_uv2_pad(i, uv2)
	tri(i, i + 1, i + 2, n)
	tri(i, i + 2, i + 3, n)


## zweiter UV-Satz (nur wo gebraucht; sonst Nullen)
var uv2s := PackedVector2Array()


func _uv2_pad(from: int, value: Vector2) -> void:
	while uv2s.size() < from:
		uv2s.append(Vector2.ZERO)
	while uv2s.size() < size():
		uv2s.append(value)


func arrays() -> Array:
	var arr := super.arrays()
	if not uv2s.is_empty():
		while uv2s.size() < size():
			uv2s.append(Vector2.ZERO)
		arr[Mesh.ARRAY_TEX_UV2] = uv2s
	return arr


## achsparalleler Quader (Weltmaß); bottom = Unterseite mitzeichnen
func box(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float, col := Color.WHITE, bottom := false) -> void:
	if x1 - x0 < 0.0005 or y1 - y0 < 0.0005 or z1 - z0 < 0.0005:
		return
	var c := Vector3((x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0)
	obox(c, Vector3(x1 - x0, y1 - y0, z1 - z0), Basis(), col, bottom)


## gedrehter Quader: Mittelpunkt, Größe, Ausrichtung
func obox(c: Vector3, s: Vector3, b: Basis, col := Color.WHITE, bottom := false) -> void:
	var hx := b.x * s.x * 0.5
	var hy := b.y * s.y * 0.5
	var hz := b.z * s.z * 0.5
	var nx := b.x.normalized()
	var ny := b.y.normalized()
	var nz := b.z.normalized()
	# +Y, ±X, ±Z, optional −Y
	quad4(c + hy - hx + hz, c + hy + hx + hz, c + hy + hx - hz, c + hy - hx - hz, ny, col, Rect2(0, 0, s.x, s.z))
	quad4(c - hy - hx + hz, c - hy + hx + hz, c + hy + hx + hz, c + hy - hx + hz, nz, col, Rect2(0, 0, s.x, s.y))
	quad4(c - hy + hx - hz, c - hy - hx - hz, c + hy - hx - hz, c + hy + hx - hz, -nz, col, Rect2(0, 0, s.x, s.y))
	quad4(c - hy + hx + hz, c - hy + hx - hz, c + hy + hx - hz, c + hy + hx + hz, nx, col, Rect2(0, 0, s.z, s.y))
	quad4(c - hy - hx - hz, c - hy - hx + hz, c + hy - hx + hz, c + hy - hx - hz, -nx, col, Rect2(0, 0, s.z, s.y))
	if bottom:
		quad4(c - hy - hx - hz, c - hy + hx - hz, c - hy + hx + hz, c - hy - hx + hz, -ny, col, Rect2(0, 0, s.x, s.z))


## Zylinder von a nach b mit Deckeln
func cyl(a: Vector3, b: Vector3, r: float, sides: int, col := Color.WHITE, caps := true) -> void:
	tube(a, b, r, r, sides, 0.0, col, col)
	if not caps:
		return
	var axis := (b - a).normalized()
	var side := axis.cross(Vector3.UP if absf(axis.y) < 0.95 else Vector3.RIGHT).normalized()
	var fwd := axis.cross(side).normalized()
	for end in [[a, -axis], [b, axis]]:
		var c: Vector3 = end[0]
		var n: Vector3 = end[1]
		var ci := vert(c, n, Vector2(0.5, 0.5), col, side)
		var first := size()
		for k in sides + 1:
			var ang := TAU * float(k) / float(sides)
			vert(c + (side * cos(ang) + fwd * sin(ang)) * r, n, Vector2(0.5 + cos(ang) * 0.5, 0.5 + sin(ang) * 0.5), col, side)
		for k in sides:
			tri(ci, first + k, first + k + 1, n)


## gedrückte Kugel (Halbachsen)
func ellipsoid(c: Vector3, r: Vector3, col := Color.WHITE, rings := 6, segs := 10) -> void:
	var start := size()
	for j in rings + 1:
		var th := PI * float(j) / rings
		for i in segs + 1:
			var ph := TAU * float(i) / segs
			var dir := Vector3(sin(th) * cos(ph), cos(th), sin(th) * sin(ph))
			vert(c + dir * r, dir, Vector2(float(i) / segs, float(j) / rings), col)
	for j in rings:
		for i in segs:
			var a := start + j * (segs + 1) + i
			var bb := a + segs + 1
			tri(a, a + 1, bb + 1, v[a] - c)
			tri(a, bb + 1, bb, v[a] - c)
