class_name VegMesh
extends RefCounted
## Sammelt Geometrie einer Oberfläche (Positionen, Normalen, Tangenten, UV, Vertexfarben, Indizes) für die
## Vegetationsgeneratoren (G6a). Vertexfarbe: R = Umgebungsverdeckung (0 dunkel … 1 frei), G = Windgewicht
## (0 starr … 1 frei beweglich), B = Zufallsphase.

var v := PackedVector3Array()
var n := PackedVector3Array()
var tg := PackedFloat32Array()
var uv := PackedVector2Array()
var c := PackedColorArray()
var idx := PackedInt32Array()


func size() -> int:
	return v.size()


func is_empty() -> bool:
	return idx.is_empty()


func vert(p: Vector3, normal: Vector3, t: Vector2, col: Color, tangent := Vector3.ZERO) -> int:
	v.append(p)
	n.append(normal)
	uv.append(t)
	c.append(col)
	if tangent == Vector3.ZERO:
		tangent = normal.cross(Vector3.UP if absf(normal.y) < 0.95 else Vector3.RIGHT).normalized()
	tg.append_array([tangent.x, tangent.y, tangent.z, 1.0])
	return v.size() - 1


## Dreieck mit Vorderseite zur Richtung `outward` (Godot: Vorderseite im Uhrzeigersinn)
func tri(a: int, b: int, cc: int, outward: Vector3) -> void:
	if (v[cc] - v[a]).cross(v[b] - v[a]).dot(outward) < 0.0:
		idx.append_array([a, cc, b])
	else:
		idx.append_array([a, b, cc])


## Blattkarte: Ansatz `base` (Unterkante Mitte), Richtung nach oben `up` (Länge = Höhe), nach rechts `right`
## (Länge = halbe Breite). UV-Rechteck im Atlas; Normale je Ecke (kugelförmig vom Kronenmittelpunkt).
func card(base: Vector3, up: Vector3, right: Vector3, r: Rect2, normals: Array, col_base: Color, col_top: Color) -> void:
	var p0 := base - right
	var p1 := base + right
	var p2 := base + right + up
	var p3 := base - right + up
	var i := v.size()
	var tangent := right.normalized()
	vert(p0, normals[0], Vector2(r.position.x, r.end.y), col_base, tangent)
	vert(p1, normals[1], Vector2(r.end.x, r.end.y), col_base, tangent)
	vert(p2, normals[2], Vector2(r.end.x, r.position.y), col_top, tangent)
	vert(p3, normals[3], Vector2(r.position.x, r.position.y), col_top, tangent)
	idx.append_array([i, i + 1, i + 2, i, i + 2, i + 3])


## Kegelstumpf von a (Radius ra) nach b (Radius rb) mit `sides` Seiten; UV: U um den Ast (Meter), V entlang (Meter)
func tube(a: Vector3, b: Vector3, ra: float, rb: float, sides: int, v0: float, col_a: Color, col_b: Color) -> float:
	var axis := b - a
	var length := axis.length()
	if length < 0.001:
		return v0
	var d := axis / length
	var side := d.cross(Vector3.UP if absf(d.y) < 0.95 else Vector3.RIGHT).normalized()
	var fwd := d.cross(side).normalized()
	var start := v.size()
	var circ := TAU * (ra + rb) * 0.5
	for k in sides + 1:
		var ang := TAU * float(k) / float(sides)
		var dir := side * cos(ang) + fwd * sin(ang)
		# Normale leicht zur Verjüngung geneigt
		var nrm := (dir + d * (ra - rb) / length).normalized()
		var tangent := d.cross(dir).normalized()
		var u := circ * float(k) / float(sides)
		vert(a + dir * ra, nrm, Vector2(u, v0), col_a, -tangent)
		vert(b + dir * rb, nrm, Vector2(u, v0 + length), col_b, -tangent)
	for k in sides:
		var i0 := start + k * 2
		var outward := (v[i0] - a) + (v[i0 + 2] - a)
		tri(i0, i0 + 2, i0 + 1, outward)
		tri(i0 + 1, i0 + 2, i0 + 3, outward)
	return v0 + length


func arrays() -> Array:
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = n
	arr[Mesh.ARRAY_TANGENT] = tg
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_COLOR] = c
	arr[Mesh.ARRAY_INDEX] = idx
	return arr


## Oberflächen [[VegMesh, Material], …] zu einem ArrayMesh (leere werden übersprungen)
static func build(surfaces: Array) -> ArrayMesh:
	var mesh := ArrayMesh.new()
	for s in surfaces:
		var vm: VegMesh = s[0]
		if vm == null or vm.is_empty():
			continue
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, vm.arrays())
		mesh.surface_set_material(mesh.get_surface_count() - 1, s[1])
	return mesh


func triangles() -> int:
	return idx.size() / 3
