class_name HeadBuilder
extends RefCounted
## Kopf aus dem Figurenbaukasten (G8) – Port von `buildHead`/`createHeadGroup` (src/world/characters/build.ts):
## Kopf, Ohren, Nase, Hals; Frisuren (kurz, Scheitel, Locken, Undercut, Glatze, Dutt, Pferdeschwanz, Bob, lang;
## C7: Stoppeln, Halbglatze, Tolle, Igel, Irokese, Afro, Dreads, Pixie, Pony, Wellen, Zöpfe, Flechtzopf, Doppeldutt),
## Bärte (C8: Walross, Zwirbel, Hufeisen, Henriquatre, Unterlippe, Koteletten, Kinnriemen, Ziegen-, Lang-, Flechtbart), Brillen (C9: `_glasses`), Kopfbedeckungen (Cap, Mütze, Hut, Helm, Polizeimütze, Kapuze), Headset/Kopfhörer.
## Grundkörper wie Three.js (SphereGeometry mit Ausschnitt, Zylinder, Torus, Kapsel, Quader), Vertexfarbe linear,
## Alpha = Materialklasse (0 Haut, 0,5 Haar, 1 Stoff). Ursprung = Halsgelenk, Kopfmitte bei y = HEAD_CY, Blick −Z.
## Die Gesichtsschale (`face_mesh`) trägt die Mimik (Shader `face.gdshader`).
## Kopfformen (C3): `shape_point` verformt Kopf, Haare, Bart, Brille und Mütze gemeinsam; Gesichtsschale und
## Augen folgen derselben Verformung (Augäpfel bleiben rund). Das Kinn bleibt am Hals, darunter wirkt nichts.

const HEAD_R := 0.13
const HEAD_CY := 0.138
const HEAD_SX := 0.93
const HEAD_SY := 1.08
const HEAD_SZ := 1.0
const KK := HEAD_R / 0.148
const HK := HEAD_R / 0.13
const FRONT := PI * 1.5
## Gesichtsschale: φ ±0,9 rad um die Blickrichtung, θ 0,85 … 2,55 rad (wie FACE_UV)
const FACE_PHI := 1.8
const FACE_THETA0 := 0.85
const FACE_THETA_LEN := 1.7
## Figurenstil „toon“: Kopf um TOON_K größer (in der Höhe zusätzlich TOON_KY, ovaler Kopf), Augen als Augäpfel
const TOON_K := 1.5
const TOON_KY := 1.12
## Augapfel: Abstand zur Mitte (φ), Höhe (θ), Lage (× Kopfradius), Radius
const TOON_EYE_PHI := 0.37
const TOON_EYE_THETA := 1.5
const TOON_EYE_K := 0.86
const TOON_EYE_R := 0.036
static var _eyes := {}
static var toon_material: ShaderMaterial

static var _cache := {}
static var _face := {}
static var material: ShaderMaterial

var _v := PackedVector3Array()
var _n := PackedVector3Array()
var _c := PackedColorArray()
var _skin := ""
var _hair := ""
var _shape := ""
## Anfang jedes Grundkörpers in _v (zum Aufteilen nach Höhe)
var _starts := PackedInt32Array()


## Kopf-Mesh für ein Aussehen (zwischengespeichert)
static func head_mesh(look: Dictionary, skin_tones: Array) -> ArrayMesh:
	var key := "%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s" % [look.get("headShape", "oval"), look.get("_toon", false), look.get("skin", 0), look.get("hair", ""), look.get("hairColor", ""), look.get("beard", ""), look.get("glasses", ""), look.get("headwear", ""), look.get("headwearColor", ""), look.get("audio", ""), look.get("topColor", "")]
	if _cache.has(key):
		return _cache[key]
	var b := HeadBuilder.new()
	var m := b._build(look, skin_tones)
	_cache[key] = m
	return m


static func shared_material(toon := false) -> ShaderMaterial:
	if material == null:
		material = ShaderMaterial.new()
		material.shader = load("res://scripts/people/head.gdshader")
		toon_material = ShaderMaterial.new()
		toon_material.shader = material.shader
		toon_material.set_shader_parameter("toon", true)
	return toon_material if toon else material


## Zwei Augäpfel (Stil „toon“) in Kopfkoordinaten; Normalen = Richtung vom Augenmittelpunkt (für eyes.gdshader)
static func eyes_mesh(shape := "oval") -> ArrayMesh:
	if _eyes.has(shape):
		return _eyes[shape]
	var geo := _sphere_geo(18, 14)
	var gv: PackedVector3Array = geo[0]
	var gi: PackedInt32Array = geo[2]
	var v := PackedVector3Array()
	var nn := PackedVector3Array()
	for s: float in [-1.0, 1.0]:
		var c := _on_head(s * TOON_EYE_PHI, TOON_EYE_THETA, TOON_EYE_K)
		var ctr := shape_point(Vector3(c.x, c.y, c.z), shape)
		for k in range(0, gi.size(), 3):
			for j: int in [0, 2, 1]:
				var p := gv[gi[k + j]]
				v.append(ctr + p * TOON_EYE_R)
				nn.append(p.normalized())
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = nn
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_eyes[shape] = m
	return m


## Gesichtsschale (Kugelausschnitt vor dem Kopf), UV = Pixel des Gesichtsbilds / 256 (oben = Scheitelseite)
static func face_mesh(shape := "oval") -> ArrayMesh:
	if _face.has(shape):
		return _face[shape]
	var ws := 28
	var hs := 22
	var v := PackedVector3Array()
	var nn := PackedVector3Array()
	var uv := PackedVector2Array()
	var idx := PackedInt32Array()
	var phi0 := FRONT - FACE_PHI / 2.0
	for iy in hs + 1:
		var fy := float(iy) / hs
		var th := FACE_THETA0 + fy * FACE_THETA_LEN
		for ix in ws + 1:
			var fx := float(ix) / ws
			var ph := phi0 + fx * FACE_PHI
			var p := Vector3(-cos(ph) * sin(th), cos(th), sin(ph) * sin(th))
			v.append(Vector3(p.x * HEAD_R * HEAD_SX * 1.008, HEAD_CY + p.y * HEAD_R * HEAD_SY * 1.008, p.z * HEAD_R * HEAD_SZ * 1.008))
			nn.append(Vector3(p.x / HEAD_SX, p.y / HEAD_SY, p.z / HEAD_SZ).normalized())
			uv.append(Vector2(fx, fy))
	for iy in hs:
		for ix in ws:
			var a := iy * (ws + 1) + ix + 1
			var b := iy * (ws + 1) + ix
			var c := (iy + 1) * (ws + 1) + ix
			var d := (iy + 1) * (ws + 1) + ix + 1
			# Godot: Vorderseite im Uhrzeigersinn (Three.js gegen den Uhrzeigersinn)
			idx.append_array([a, d, b, b, d, c])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_NORMAL] = nn
	arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_INDEX] = idx
	var dv := _deform(v, nn, shape)
	arr[Mesh.ARRAY_VERTEX] = dv[0]
	arr[Mesh.ARRAY_NORMAL] = dv[1]
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_face[shape] = m
	return m


## Kopfform: Punkt in Kopfkoordinaten verformen. Breite/Tiefe je Höhe, Höhe um das Kinn gestreckt,
## „eckig“ drückt die Diagonalen nach außen (kantiger Schädel). Unterhalb des Kinns läuft die Wirkung aus.
static func shape_point(p: Vector3, shape: String) -> Vector3:
	if shape == "" or shape == "oval":
		return p
	var ny := (p.y - HEAD_CY) / (HEAD_R * HEAD_SY)
	var w := clampf((ny + 1.3) / 0.4, 0.0, 1.0)
	if w <= 0.0:
		return p
	w = w * w * (3.0 - 2.0 * w)
	var cy := clampf(ny, -1.0, 1.0)
	var sx := 1.0
	var sz := 1.0
	var sy := 1.0
	var sq := 0.0
	match shape:
		"rund":
			sx = 1.13
			sz = 1.05
			sy = 0.89
		"lang":
			sx = 0.91
			sz = 0.97
			sy = 1.11
		"eckig":
			sx = 1.03
			sy = 0.97
			sq = 0.12 * clampf((0.9 - cy) / 0.5, 0.0, 1.0)
		"birne":
			sx = 1.0 - 0.11 * cy
			sz = 1.02 - 0.03 * cy
		"herz":
			sx = 1.02 + 0.12 * cy
			sy = 1.04
	var q := p
	if sq > 0.0:
		var s2 := sin(2.0 * atan2(p.z, p.x))
		var f := 1.0 + sq * s2 * s2
		q.x *= f
		q.z *= f
	q.x *= sx
	q.z *= sz
	var chin := HEAD_CY - HEAD_R * HEAD_SY
	q.y = chin + (p.y - chin) * sy
	return p.lerp(q, w)


## Ecken und Normalen eines Meshs mit der Kopfform verformen (Normalen über die Jacobi-Matrix)
static func _deform(v: PackedVector3Array, n: PackedVector3Array, shape: String) -> Array:
	if shape == "" or shape == "oval":
		return [v, n]
	var e := 0.002
	for i in v.size():
		var p := v[i]
		var jx := (shape_point(p + Vector3(e, 0, 0), shape) - shape_point(p - Vector3(e, 0, 0), shape)) / (2.0 * e)
		var jy := (shape_point(p + Vector3(0, e, 0), shape) - shape_point(p - Vector3(0, e, 0), shape)) / (2.0 * e)
		var jz := (shape_point(p + Vector3(0, 0, e), shape) - shape_point(p - Vector3(0, 0, e), shape)) / (2.0 * e)
		var j := Basis(jx, jy, jz)
		if absf(j.determinant()) > 1e-6:
			n[i] = (j.inverse().transposed() * n[i]).normalized()
		v[i] = shape_point(p, shape)
	return [v, n]


# ------------------------------------------------------------------ Grundkörper

## Transformation wie Three.js `compose(pos, Euler XYZ, scale)`
static func _tf(t: Dictionary) -> Transform3D:
	var b := Basis(Vector3.RIGHT, float(t.get("rx", 0.0))) * Basis(Vector3.UP, float(t.get("ry", 0.0))) * Basis(Vector3.BACK, float(t.get("rz", 0.0)))
	b = b * Basis.from_scale(Vector3(float(t.get("sx", 1.0)), float(t.get("sy", 1.0)), float(t.get("sz", 1.0))))
	return Transform3D(b, Vector3(float(t.get("x", 0.0)), float(t.get("y", 0.0)), float(t.get("z", 0.0))))


## Farbe (Hex oder Color) → lineare Vertexfarbe mit Materialklasse im Alpha
func _col(color: Variant) -> Color:
	var cls := 1.0
	var c: Color
	if color is String:
		var s: String = color
		cls = 0.0 if s == _skin else (0.5 if s == _hair else 1.0)
		c = Color(s).srgb_to_linear()
	else:
		c = color
	return Color(c.r, c.g, c.b, cls)


## Dreiecke (Three.js-Umlauf) mit Transformation anhängen
func _add(v: PackedVector3Array, n: PackedVector3Array, idx: PackedInt32Array, color: Variant, t: Variant) -> void:
	var tf: Transform3D = t if t is Transform3D else _tf(t)
	var nb := tf.basis.inverse().transposed()
	var col := _col(color)
	_starts.append(_v.size())
	for k in range(0, idx.size(), 3):
		for j: int in [0, 2, 1]:
			var i := idx[k + j]
			_v.append(tf * v[i])
			_n.append((nb * n[i]).normalized())
			_c.append(col)


## SphereGeometry(1, ws, hs, phiStart, phiLength, thetaStart, thetaLength)
static func _sphere_geo(ws: int, hs: int, phi0 := 0.0, phi_len := TAU, th0 := 0.0, th_len := PI) -> Array:
	var v := PackedVector3Array()
	var idx := PackedInt32Array()
	var th_end := minf(th0 + th_len, PI)
	for iy in hs + 1:
		var th := th0 + float(iy) / hs * th_len
		for ix in ws + 1:
			var ph := phi0 + float(ix) / ws * phi_len
			v.append(Vector3(-cos(ph) * sin(th), cos(th), sin(ph) * sin(th)))
	for iy in hs:
		for ix in ws:
			var a := iy * (ws + 1) + ix + 1
			var b := iy * (ws + 1) + ix
			var c := (iy + 1) * (ws + 1) + ix
			var d := (iy + 1) * (ws + 1) + ix + 1
			if iy != 0 or th0 > 0.0:
				idx.append_array([a, b, d])
			if iy != hs - 1 or th_end < PI:
				idx.append_array([b, c, d])
	return [v, v.duplicate(), idx]


static func _cyl_geo(rt: float, rb: float, h: float, seg: int) -> Array:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	var slope := (rb - rt) / h
	for y in 2:
		var r := rt + (rb - rt) * y
		for x in seg + 1:
			var th := float(x) / seg * TAU
			v.append(Vector3(r * sin(th), -y * h + h / 2.0, r * cos(th)))
			n.append(Vector3(sin(th), slope, cos(th)).normalized())
	for x in seg:
		var a := x
		var b := seg + 1 + x
		var c := seg + 1 + x + 1
		var d := x + 1
		idx.append_array([a, b, d, b, c, d])
	for top: bool in [true, false]:
		var r := rt if top else rb
		if r <= 0.0:
			continue
		var y := h / 2.0 if top else -h / 2.0
		var ny := 1.0 if top else -1.0
		var center := v.size()
		v.append(Vector3(0, y, 0))
		n.append(Vector3(0, ny, 0))
		for x in seg + 1:
			var th := float(x) / seg * TAU
			v.append(Vector3(r * sin(th), y, r * cos(th)))
			n.append(Vector3(0, ny, 0))
		for x in seg:
			if top:
				idx.append_array([center + 1 + x, center, center + 2 + x])
			else:
				idx.append_array([center, center + 1 + x, center + 2 + x])
	return [v, n, idx]


static func _torus_geo(r: float, tube: float, arc: float, radial: int, tubular: int) -> Array:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	for j in radial + 1:
		for i in tubular + 1:
			var u := float(i) / tubular * arc
			var w := float(j) / radial * TAU
			var p := Vector3((r + tube * cos(w)) * cos(u), (r + tube * cos(w)) * sin(u), tube * sin(w))
			v.append(p)
			n.append((p - Vector3(r * cos(u), r * sin(u), 0)).normalized())
	for j in range(1, radial + 1):
		for i in range(1, tubular + 1):
			var a := (tubular + 1) * j + i - 1
			var b := (tubular + 1) * (j - 1) + i - 1
			var c := (tubular + 1) * (j - 1) + i
			var d := (tubular + 1) * j + i
			idx.append_array([a, b, d, b, c, d])
	return [v, n, idx]


## Kapsel (Radius r, Länge des Mittelteils len, Mitte im Ursprung) als Drehkörper
static func _capsule_geo(r: float, len: float) -> Array:
	var prof: Array[Vector2] = []
	var cap := 5
	for i in cap + 1:
		var a := -PI / 2.0 + float(i) / cap * PI / 2.0
		prof.append(Vector2(r * cos(a), -len / 2.0 + r * sin(a)))
	for i in cap + 1:
		var a := float(i) / cap * PI / 2.0
		prof.append(Vector2(r * cos(a), len / 2.0 + r * sin(a)))
	var seg := 12
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	var center_y := 0.0
	for k in prof.size():
		var pr := prof[k]
		var ny := (pr.y + len / 2.0) if pr.y < -len / 2.0 + 1e-6 else ((pr.y - len / 2.0) if pr.y > len / 2.0 - 1e-6 else 0.0)
		for x in seg + 1:
			var th := float(x) / seg * TAU
			v.append(Vector3(pr.x * sin(th), pr.y, pr.x * cos(th)))
			n.append(Vector3(pr.x * sin(th), ny, pr.x * cos(th)).normalized())
	for k in prof.size() - 1:
		for x in seg:
			var a := k * (seg + 1) + x
			var b := (k + 1) * (seg + 1) + x
			# Ringe laufen von unten nach oben (umgekehrt wie beim Zylinder)
			idx.append_array([a, a + 1, b, b, a + 1, b + 1])
	return [v, n, idx]


static func _box_geo() -> Array:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	for axis in 3:
		for s: float in [1.0, -1.0]:
			var nn := Vector3.ZERO
			nn[axis] = s
			var u := Vector3.ZERO
			u[(axis + 1) % 3] = 1.0
			var w := nn.cross(u)
			var base := v.size()
			for q: Vector2 in [Vector2(-1, -1), Vector2(1, -1), Vector2(1, 1), Vector2(-1, 1)]:
				v.append(nn * 0.5 + u * q.x * 0.5 + w * q.y * 0.5)
				n.append(nn)
			idx.append_array([base, base + 1, base + 2, base, base + 2, base + 3])
	return [v, n, idx]


static var _protos := {}


static func _proto(key: String, make: Callable) -> Array:
	if not _protos.has(key):
		_protos[key] = make.call()
	return _protos[key]


func ellipsoid(rx: float, ry: float, rz: float, color: Variant, t: Dictionary = {}, seg := 16) -> void:
	var hs := maxi(8, roundi(seg * 0.75))
	var g := _proto("s|%d|%d" % [seg, hs], func() -> Array: return _sphere_geo(seg, hs))
	var tt := t.duplicate()
	tt.sx = rx
	tt.sy = ry
	tt.sz = rz
	_add(g[0], g[1], g[2], color, tt)


func sphere(r: float, color: Variant, t: Dictionary = {}, seg := 12) -> void:
	ellipsoid(r, r, r, color, t, seg)


func shell(color: Variant, t: Dictionary, phi0: float, phi_len: float, th0: float, th_len: float, seg := 22) -> void:
	var hs := maxi(6, roundi(seg / 2.0))
	var g := _proto("sh|%.3f|%.3f|%.3f|%.3f|%d" % [phi0, phi_len, th0, th_len, seg], func() -> Array: return _sphere_geo(seg, hs, phi0, phi_len, th0, th_len))
	_add(g[0], g[1], g[2], color, t)


func capsule(r: float, len: float, color: Variant, t: Dictionary = {}) -> void:
	var g := _proto("c|%.4f|%.4f" % [r, len], func() -> Array: return _capsule_geo(r, len))
	_add(g[0], g[1], g[2], color, t)


func box(w: float, h: float, d: float, color: Variant, t: Dictionary = {}) -> void:
	var g := _proto("b", func() -> Array: return _box_geo())
	var tt := t.duplicate()
	tt.sx = w * float(t.get("sx", 1.0))
	tt.sy = h * float(t.get("sy", 1.0))
	tt.sz = d * float(t.get("sz", 1.0))
	_add(g[0], g[1], g[2], color, tt)


func cyl(rt: float, rb: float, h: float, color: Variant, t: Dictionary = {}, seg := 16) -> void:
	var g := _proto("y|%.4f|%.4f|%.4f|%d" % [rt, rb, h, seg], func() -> Array: return _cyl_geo(rt, rb, h, seg))
	_add(g[0], g[1], g[2], color, t)


func torus(r: float, tube: float, color: Variant, t: Dictionary = {}, arc := TAU, radial := 6, tubular := 18) -> void:
	var g := _proto("t|%.4f|%.4f|%.3f|%d|%d" % [r, tube, arc, radial, tubular], func() -> Array: return _torus_geo(r, tube, arc, radial, tubular))
	_add(g[0], g[1], g[2], color, t)


func stick(a: Vector3, b: Vector3, r: float, color: Variant) -> void:
	var dir := b - a
	var g := _proto("y|%.4f|%.4f|1.0000|8" % [r, r], func() -> Array: return _cyl_geo(r, r, 1.0, 8))
	var q := Quaternion(Vector3.UP, dir.normalized())
	var tf := Transform3D(Basis(q) * Basis.from_scale(Vector3(1, dir.length(), 1)), a + dir * 0.5)
	_add(g[0], g[1], g[2], color, tf)


## Kleine, grobe Kugel (64 Dreiecke) für Haarbüschel und Zopfknoten
func tuft(rx: float, ry: float, rz: float, color: Variant, p: Vector3) -> void:
	var g := _proto("tuft", func() -> Array: return _sphere_geo(8, 5))
	_add(g[0], g[1], g[2], color, {"x": p.x, "y": p.y, "z": p.z, "sx": rx, "sy": ry, "sz": rz})


## Strähne: runder Schlauch durch die Punkte (Catmull-Rom), Radius von r0 nach r1, beide Enden zugespitzt
func strand(pts: Array[Vector3], r0: float, r1: float, color: Variant, flat := 1.0) -> void:
	var path := PackedVector3Array()
	var last := pts.size() - 1
	var thin := r0 < 0.02   # dünne Strähnen gröber (es sind viele)
	var sub := 2 if thin else 3
	for i in last:
		for k in sub:
			path.append(pts[i].cubic_interpolate(pts[i + 1], pts[maxi(i - 1, 0)], pts[mini(i + 2, last)], float(k) / sub))
	path.append(pts[last])
	var seg := 5 if thin else 6
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	var rows := path.size()
	for i in rows:
		var d := (path[mini(i + 1, rows - 1)] - path[maxi(i - 1, 0)]).normalized()
		# e1 zeigt vom Kopf weg (flache Strähnen liegen an)
		var out_dir := Vector3(path[i].x, path[i].y - HEAD_CY, path[i].z)
		var e1 := out_dir - d * out_dir.dot(d)
		e1 = e1.normalized() if e1.length() > 0.001 else d.cross(Vector3.RIGHT).normalized()
		var e2 := e1.cross(d)
		var u := float(i) / (rows - 1)
		var r := lerpf(r0, r1, u) * (0.12 if i == 0 or i == rows - 1 else (0.7 if i == 1 or i == rows - 2 else 1.0))
		for x in seg + 1:
			var a := float(x) / seg * TAU
			v.append(path[i] + e1 * cos(a) * r * flat + e2 * sin(a) * r)
			n.append((e1 * cos(a) / flat + e2 * sin(a)).normalized())
	for i in rows - 1:
		for x in seg:
			var a := i * (seg + 1) + x
			var b := a + seg + 1
			idx.append_array([a, b, a + 1, b, b + 1, a + 1])
	_add(v, n, idx, color, Transform3D.IDENTITY)


## Kegel (Haarstachel) am Punkt p in Richtung dir
func spike(p: Vector3, dir: Vector3, r: float, h: float, color: Variant, flat := 1.0) -> void:
	var g := _proto("k|%.4f|%.4f" % [r, h], func() -> Array: return _cyl_geo(r * 0.12, r, h, 8))
	var tf := Transform3D(Basis(Quaternion(Vector3.UP, dir.normalized())) * Basis.from_scale(Vector3(flat, 1, 1)), p + dir.normalized() * h * 0.4)
	_add(g[0], g[1], g[2], color, tf)


## Geflochtener Zopf entlang der Punkte: versetzte Knoten, Haargummi und Quaste
func braid(pts: Array[Vector3], r: float, hair: String, side: Vector3) -> void:
	var knots := 9
	var last := pts.size() - 1
	for i in knots:
		var u := float(i) / (knots - 1) * last
		var a := mini(int(u), last - 1)
		var p := pts[a].lerp(pts[a + 1], u - a)
		var k := 1.0 - 0.3 * i / knots
		var s := 1.0 if i % 2 == 0 else -1.0
		tuft(r * 1.05 * k, r * 0.85 * k, r * 0.9 * k, _shade(hair, 1.0 if i % 2 == 0 else 0.86), p + side * s * r * 0.3)
	var e := pts[last]
	sphere(r * 0.6, "#b23a32", {"x": e.x, "y": e.y - r * 0.7, "z": e.z}, 8)
	ellipsoid(r * 0.6, r * 1.2, r * 0.6, hair, {"x": e.x, "y": e.y - r * 1.9, "z": e.z}, 10)


## Umriss eines Brillenglases (Einheit Glasradius): x nach außen (zum Ohr), y nach oben; a = 0 außen, PI/2 oben
static func _lens_outline(kind: String, a: float) -> Vector2:
	var c := cos(a)
	var s := sin(a)
	# abgerundetes Rechteck (Superellipse), Exponent 2/n
	var se := func(n: float) -> Vector2: return Vector2(signf(c) * pow(absf(c), 2.0 / n), signf(s) * pow(absf(s), 2.0 / n))
	match kind:
		"nickel":
			return Vector2(c, s) * 0.9
		"rundsonne":
			return Vector2(c, s) * 0.96
		"horn":
			var p: Vector2 = se.call(3.6)
			return Vector2(p.x * (1.04 + 0.07 * p.y) + 0.12, p.y * 0.86)
		"browline":
			var p: Vector2 = se.call(3.0)
			return Vector2(p.x * (1.0 + 0.1 * p.y) + 0.12, p.y * 0.84)
		"randlos":
			var p: Vector2 = se.call(3.0)
			return Vector2(p.x * 1.0 + 0.08, p.y * 0.68)
		"katzenauge":
			var wing := maxf(0.0, c) * maxf(0.0, s)
			return Vector2(c * 1.02 + wing * 0.62 + 0.1, s * 0.74 + wing * 0.8)
		"lesebrille":
			return Vector2(c * 0.94, s * 0.72 if s < 0.0 else s * 0.12)
		"pilot":
			var p: Vector2 = se.call(2.4)
			return Vector2(p.x * (1.0 + 0.1 * p.y) + 0.1 - 0.06 * p.y, p.y * (0.8 if p.y > 0.0 else 1.12))
		"herz":
			# klassische Herzkurve, auf Glasgröße gebracht
			var hx := 16.0 * pow(c, 3.0)
			var hy := 13.0 * s + 5.0 * cos(2.0 * a) + 2.0 * sin(3.0 * a) - cos(4.0 * a)
			return Vector2(hx / 15.0 + 0.1, hy / 14.0 + 0.1)
	return Vector2(c, s)


## Rohr entlang einer Punktfolge (Brillenrand); closed schließt den Ring
func rim(pts: PackedVector3Array, r: float, color: Variant, closed := true) -> void:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	var m := pts.size()
	var seg := 5
	var rows := m + 1 if closed else m
	for i in rows:
		var p := pts[i % m]
		var nx := pts[(i + 1) % m] if closed else pts[mini(i + 1, m - 1)]
		var pv := pts[(i + m - 1) % m] if closed else pts[maxi(i - 1, 0)]
		var d := (nx - pv).normalized()
		var e1 := (Vector3.FORWARD - d * Vector3.FORWARD.dot(d)).normalized()
		var e2 := e1.cross(d)
		for x in seg + 1:
			var a := float(x) / seg * TAU
			var o := e1 * cos(a) + e2 * sin(a)
			v.append(p + o * r)
			n.append(o)
	for i in rows - 1:
		for x in seg:
			var a := i * (seg + 1) + x
			var b := a + seg + 1
			idx.append_array([a, b, a + 1, b, b + 1, a + 1])
	_add(v, n, idx, color, Transform3D.IDENTITY)


## Getöntes Glas: leicht gewölbte Scheibe im Umriss, Farbverlauf von oben nach unten
func lens(pts: PackedVector3Array, bulge: float, top: String, bottom: String) -> void:
	var mid := Vector3.ZERO
	var lo := INF
	var hi := -INF
	for p in pts:
		mid += p / pts.size()
		lo = minf(lo, p.y)
		hi = maxf(hi, p.y)
	mid.z -= bulge
	var v := PackedVector3Array([mid])
	var n := PackedVector3Array([Vector3.FORWARD])
	var idx := PackedInt32Array()
	for p in pts:
		v.append(p)
		n.append(((p - mid) * Vector3(1, 1, 0) * 9.0 + Vector3.FORWARD).normalized())
	for i in pts.size():
		var b := 1 + i
		var c := 1 + (i + 1) % pts.size()
		if (v[b] - mid).cross(v[c] - mid).z > 0.0:
			idx.append_array([0, c, b])
		else:
			idx.append_array([0, b, c])
	var from := _v.size()
	_add(v, n, idx, top, Transform3D.IDENTITY)
	for i in range(from, _v.size()):
		var c := _mix(bottom, top, clampf((_v[i].y - lo) / maxf(hi - lo, 0.001), 0.0, 1.0))
		_c[i] = Color(c.r, c.g, c.b, 1.0)


## Scheibe zwischen Ober- und Unterkante (gleich viele Punkte), Farbverlauf von oben nach unten
func _strip(top: PackedVector3Array, low: PackedVector3Array, c_top: String, c_low: String) -> void:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var idx := PackedInt32Array()
	var m := top.size()
	for i in m:
		var d := top[mini(i + 1, m - 1)] - top[maxi(i - 1, 0)]
		var nn := Vector3(d.z, 0, -d.x).normalized()
		nn = nn if nn.z < 0.0 else -nn
		v.append_array([top[i], low[i]])
		n.append_array([nn, nn])
	for i in m - 1:
		var a := i * 2
		if (v[a + 1] - v[a]).cross(v[a + 2] - v[a]).z > 0.0:
			idx.append_array([a, a + 2, a + 1, a + 1, a + 2, a + 3])
		else:
			idx.append_array([a, a + 1, a + 2, a + 1, a + 3, a + 2])
	var from := _v.size()
	_add(v, n, idx, c_top, Transform3D.IDENTITY)
	var lo := low[m / 2].y
	var hi := top[0].y
	for i in range(from, _v.size()):
		var c := _mix(c_low, c_top, clampf((_v[i].y - lo) / maxf(hi - lo, 0.001), 0.0, 1.0))
		_c[i] = Color(c.r, c.g, c.b, 1.0)


## Brillenbügel vom Glasrand außen am Augapfel und am Kopf entlang bis hinter das Ohr
func _temple(s: float, a: Vector3, r: float, color: Variant) -> void:
	var pts := PackedVector3Array([a])
	var ear := Vector3(HEAD_R * HEAD_SX * 1.04, HEAD_CY + 0.014, 0.012)
	for z: float in [-0.098, -0.07, -0.035]:
		if z <= a.z + 0.006:
			continue
		var t := (z - a.z) / (ear.z - a.z)
		# Kopfoberfläche in dieser Tiefe, mindestens auf der Geraden zum Ohr
		var x := HEAD_R * HEAD_SX * 1.03 * sqrt(maxf(1.0 - pow(z / HEAD_R, 2.0), 0.0))
		pts.append(Vector3(s * maxf(x, lerpf(absf(a.x), ear.x, t * 0.8)), lerpf(a.y, ear.y, t), z))
	pts.append(Vector3(s * ear.x, ear.y, ear.z))
	rim(pts, r, color, false)


## Brillen aus C9: Rand und Glas aus einem Umriss je Auge, Steg, Bügel zum Ohr. Gläser im Stil „toon“ vor den Augäpfeln
func _glasses(kind: String, toon: bool) -> void:
	var R := HEAD_R
	var gx := 0.036 * KK
	var ey := HEAD_CY + cos(1.52) * R * HEAD_SY
	var ez := -R * 1.045
	var r := 0.021 * KK
	if toon:
		var ec := _on_head(TOON_EYE_PHI, TOON_EYE_THETA, TOON_EYE_K)
		gx = absf(ec.x)
		ey = ec.y
		ez = ec.z - TOON_EYE_R * 1.05
		r *= 1.9
	# [Randfarbe, Randstärke, Glas oben, Glas unten] – ohne Glasfarbe bleibt das Auge frei
	var spec: Array = {
		"nickel": ["#b8924a", 0.0017, "", ""], "horn": ["#2e1c12", 0.0046, "", ""], "katzenauge": ["#8a1f3a", 0.0034, "", ""],
		"randlos": ["#aab2ba", 0.0011, "", ""], "browline": ["#b8bcc2", 0.0015, "", ""], "lesebrille": ["#7a3020", 0.0024, "", ""],
		"schutzbrille": ["#e0a81c", 0.0042, "", ""], "pilot": ["#c9a24a", 0.0018, "#1d1a14", "#7a6238"], "rundsonne": ["#8f969e", 0.0018, "#17323c", "#3f8794"],
		"sport": ["#17191c", 0.0036, "#c2371a", "#f0a030"], "herz": ["#e0457a", 0.0034, "#5a1030", "#b03060"],
	}.get(kind, ["#1c1c1e", 0.0026, "", ""])
	var col: String = spec[0]
	var tube: float = spec[1] * (1.0 if toon else 0.75)
	# Einteilige Scheibe über beide Augen (Sport- und Schutzbrille)
	var visor := kind == "sport" or kind == "schutzbrille"
	if kind == "lesebrille":
		ey -= r * 0.5   # sitzt vorn auf der Nase, Blick über den Rand
	# Gläser dürfen sich über der Nase nicht berühren
	var shift := maxf(0.0, -(gx - 0.0045 - tube) - _lens_outline(kind, PI).x * r)
	var steps := 24 if kind == "herz" or visor else 18
	for s: float in [-1.0, 1.0]:
		var pts := PackedVector3Array()
		var at := func(u: float, y: float) -> Vector3:
			# u = Abstand von der Augenmitte nach außen; Außenrand biegt sich zum Kopf, die Scheibe rund um den Augapfel
			var o := maxf(u, 0.0)
			var wrap := 0.16 * o * o / r
			if visor:
				var er := r * 1.3
				wrap = er - sqrt(maxf(er * er - o * o, 0.0)) - r * 0.12
			return Vector3(s * (gx + u), ey + y, ez + wrap)
		if visor:
			var hu := 0.74 if kind == "sport" else 0.86
			var wo := r * 1.16
			# oben von der Mitte nach außen, unten zurück (Aussparung für die Nase)
			var half := steps / 2
			for i in half + 1:
				var t := float(i) / half
				var y := r * hu * (1.0 - pow(t, 5.0) * 0.55)
				pts.append(at.call(lerpf(-gx, wo, t), y))
			for i in half:
				var t := 1.0 - float(i) / half
				var y := -r * hu * (1.0 - pow(t, 5.0) * 0.7) * smoothstep(-0.55, 0.45, t)
				pts.append(at.call(lerpf(-gx, wo, t), y))
			pts.append(at.call(-gx, 0.0))
			if kind == "sport":
				# Scheibe aus Streifen (folgt der Biegung)
				var top := pts.slice(0, half + 1)
				var low := PackedVector3Array()
				for i in half + 1:
					var t := float(i) / half
					low.append(at.call(lerpf(-gx, wo, t), -r * hu * (1.0 - pow(t, 5.0) * 0.7) * smoothstep(-0.55, 0.45, t)))
				_strip(top, low, spec[2], spec[3])
				rim(pts.slice(0, half + 2), tube, col, false)
			else:
				rim(pts, tube, col, false)
				# Seitenschutz
				var a: Vector3 = at.call(wo, 0.0)
				box(0.004, r * 0.8, 0.03, col, {"x": a.x, "y": ey, "z": a.z + 0.014, "ry": s * 0.3})
		else:
			for i in steps:
				var o := _lens_outline(kind, (i + 0.5) / steps * TAU)
				pts.append(at.call(o.x * r + shift, o.y * r))
			if spec[2] != "":
				lens(pts, r * 0.12, spec[2], spec[3])
			rim(pts, tube, col)
			if kind == "browline":
				# kräftige Oberkante
				var brow := PackedVector3Array()
				for i in 9:
					var o := _lens_outline(kind, lerpf(PI * 0.97, PI * 0.03, i / 8.0))
					brow.append(at.call(o.x * r * 1.03 + shift, o.y * r) + Vector3(0, 0, -0.001))
				rim(brow, tube * 3.2, "#2a1a12", false)
		# Bügel vom äußeren Rand zum Ohr
		var out_pt: Vector3 = pts[0]
		for p in pts:
			if absf(p.x) > absf(out_pt.x):
				out_pt = p
		var arm := col if kind != "browline" else "#2a1a12"
		_temple(s, out_pt, clampf(tube * 0.9, 0.0014, 0.003), arm)
	# Steg über der Nase
	if visor:
		return
	var inner := gx + _lens_outline(kind, PI).x * r + shift
	var by := ey + (r * 0.02 if kind == "lesebrille" else r * 0.22)
	var bridge := PackedVector3Array()
	for i in 5:
		var t := i / 2.0 - 1.0
		bridge.append(Vector3(t * (inner + tube), by + (1.0 - t * t) * r * 0.14, ez - (1.0 - t * t) * 0.003))
	rim(bridge, maxf(tube * 0.9, 0.0013), col, false)
	if kind == "pilot":
		# zweiter, gerader Steg
		stick(Vector3(-inner - r * 0.35, ey + r * 0.72, ez), Vector3(inner + r * 0.35, ey + r * 0.72, ez), tube, col)


static func _pt(d_phi: float, theta: float, k := 1.0) -> Vector3:
	var d := _on_head(d_phi, theta, k)
	return Vector3(d.x, d.y, d.z)


# ------------------------------------------------------------------ Kopf

static func _on_head(d_phi: float, theta: float, k := 1.0) -> Dictionary:
	var phi := FRONT + d_phi
	return {"x": -cos(phi) * sin(theta) * HEAD_R * HEAD_SX * k, "y": HEAD_CY + cos(theta) * HEAD_R * HEAD_SY * k, "z": sin(phi) * sin(theta) * HEAD_R * HEAD_SZ * k}


static func _head_scale(k: float) -> Dictionary:
	return {"y": HEAD_CY, "sx": HEAD_R * HEAD_SX * k, "sy": HEAD_R * HEAD_SY * k, "sz": HEAD_R * HEAD_SZ * k}


static func _shade(hex: String, f: float) -> Color:
	var c := Color(hex).srgb_to_linear()
	return Color(c.r * f, c.g * f, c.b * f)


static func _mix(a: String, b: String, k: float) -> Color:
	return Color(a).srgb_to_linear().lerp(Color(b).srgb_to_linear(), k)


static func _with(d: Dictionary, extra: Dictionary) -> Dictionary:
	var o := d.duplicate()
	o.merge(extra, true)
	return o


func _build(l: Dictionary, skin_tones: Array) -> ArrayMesh:
	var skin: String = skin_tones[clampi(int(l.get("skin", 2)), 0, skin_tones.size() - 1)]
	var hair: String = l.get("hairColor", "#1c1714")
	_skin = skin
	_hair = hair
	_shape = str(l.get("headShape", "oval"))
	var R := HEAD_R
	var toon := bool(l.get("_toon", false))
	# Stil „toon“: etwas weniger Segmente (leicht kantig), runde Knollennase, Hals trotz großem Kopf schlank
	ellipsoid(R * HEAD_SX, R * HEAD_SY, R * HEAD_SZ, skin, {"y": HEAD_CY}, 18 if toon else 24)
	for s: float in [-1.0, 1.0]:
		ellipsoid(0.014 * KK, 0.027 * KK, 0.021 * KK, skin, {"x": s * R * HEAD_SX * 0.97, "y": HEAD_CY - 0.006, "z": 0.008}, 10)
	if toon:
		ellipsoid(0.019 * KK, 0.017 * KK, 0.022 * KK, skin, _on_head(0, 1.9, 0.97), 10)
		cyl(0.03, 0.034, 0.12 / (TOON_K * TOON_KY), skin, {"y": -0.02}, 10)
	else:
		ellipsoid(0.017 * KK, 0.021 * KK, 0.024 * KK, skin, _on_head(0, 1.78, 0.97), 10)
		cyl(0.046, 0.05, 0.1, skin, {"y": 0.0}, 12)
	var covered: bool = not str(l.get("headwear", "keine")) in ["keine", "stirnband"]
	var hs := func(k: float, tilt: float, th_len: float, color: Variant = hair) -> void:
		shell(color, _with(_head_scale(k), {"rx": tilt}), 0, TAU, 0, th_len)
	var back_shell := func(k: float, th0: float, th1: float, open := 2.0) -> void:
		shell(hair, _head_scale(k), PI / 2.0 - (TAU - open) / 2.0, TAU - open, th0, th1 - th0)
	match str(l.get("hair", "kurz")):
		"kurz":
			hs.call(1.055, 0.32, PI * 0.5)
		"scheitel":
			hs.call(1.06, 0.3, PI * 0.5)
			if not covered:
				ellipsoid(0.085, 0.032, 0.06, hair, _with(_on_head(0.25, 0.75, 1.05), {"rz": -0.35, "rx": 0.35}))
				ellipsoid(0.07, 0.04, 0.09, hair, _on_head(-0.5, 0.55, 1.0))
		"locken":
			hs.call(1.07, 0.3, PI * 0.52)
			if not covered:
				for i in 20:
					var a := i * 2.39996
					var th := 0.2 + (i / 20.0) * 1.15
					var d_phi := fmod(a, TAU) - PI
					if absf(d_phi) < 0.75 and th > 0.9:
						continue
					sphere((0.036 + (i % 3) * 0.004) * KK, _shade(hair, 0.9 + (i % 4) * 0.06), _on_head(d_phi, th, 1.07), 8)
		"undercut":
			hs.call(1.03, 0.3, PI * 0.55, _mix(hair, skin, 0.45))
			if not covered:
				ellipsoid(R * 0.86, R * 0.34, R * 0.95, hair, {"y": HEAD_CY + R * 0.74, "z": -R * 0.08, "rx": -0.18})
		"glatze":
			pass
		"dutt":
			hs.call(1.055, 0.28, PI * 0.5)
			if not covered:
				sphere(0.058, hair, {"y": HEAD_CY + R * 0.92, "z": R * 0.5})
		"pferdeschwanz":
			hs.call(1.055, 0.28, PI * 0.5)
			sphere(0.026, _shade(hair, 0.7), {"y": HEAD_CY + R * 0.35, "z": R * 1.02}, 8)
			capsule(0.034, 0.16, hair, {"y": HEAD_CY + R * 0.35 - 0.1, "z": R * 1.12, "rx": -0.3})
		"bob":
			hs.call(1.07, 0.3, PI * 0.5)
			back_shell.call(1.09, PI * 0.42, PI * 0.72)
		"lang":
			hs.call(1.07, 0.3, PI * 0.5)
			back_shell.call(1.09, PI * 0.42, PI * 0.8)
			capsule(0.075, 0.2, hair, {"y": HEAD_CY - 0.2, "z": R * 0.72, "sx": 1.45, "sz": 0.5})
			for s: float in [-1.0, 1.0]:
				capsule(0.034, 0.12, hair, {"x": s * R * 0.86, "y": HEAD_CY - 0.11, "z": R * 0.05})
		"stoppeln":
			hs.call(1.045, 0.3, PI * 0.53, _mix(hair, skin, 0.28))
		"halbglatze":
			back_shell.call(1.05, PI * 0.4, PI * 0.68, 3.5)
		"tolle":
			hs.call(1.045, 0.3, PI * 0.52)
			if not covered:
				for i in 5:
					var x := (i - 2) * 0.36
					var pts: Array[Vector3] = [_pt(x, 0.98, 1.02), _pt(x * 0.9, 0.78, 1.3), _pt(x * 0.8, 0.3, 1.32), Vector3(_pt(x, 0.6).x * 0.9, HEAD_CY + R * 0.82, R * 0.6)]
					strand(pts, 0.036, 0.024, _shade(hair, 0.94 + (i % 2) * 0.08))
		"igel":
			hs.call(1.05, 0.3, PI * 0.5)
			if not covered:
				for i in 46:
					var th := 0.12 + sqrt(i / 46.0) * 1.3
					var d_phi := fmod(i * 2.39996, TAU) - PI
					if absf(d_phi) < 1.0 and th > 0.95:
						continue
					var p := _pt(d_phi, th, 1.0)
					spike(p, (p - Vector3(0, HEAD_CY, 0)).normalized() + Vector3(0, 0.45, 0), 0.026, 0.07, _shade(hair, 0.92 + (i % 3) * 0.07))
		"irokese":
			hs.call(1.045, 0.3, PI * 0.53, _mix(hair, skin, 0.55))
			if not covered:
				for i in 11:
					var a := lerpf(-0.95, 1.75, i / 10.0)
					var dir := Vector3(0, cos(a), sin(a))
					var h := 0.085 + 0.03 * sin(PI * i / 10.0)
					spike(Vector3(0, HEAD_CY + dir.y * R * HEAD_SY * 0.97, dir.z * R * 0.97), dir, 0.034, h, _shade(hair, 0.95 + (i % 2) * 0.09), 0.55)
		"afro":
			hs.call(1.06, 0.3, PI * 0.52)
			if covered:
				for s: float in [-1.0, 1.0]:
					ellipsoid(R * 0.3, R * 0.46, R * 0.5, hair, {"x": s * R * 0.92, "y": HEAD_CY - R * 0.12, "z": R * 0.35})
				ellipsoid(R * 0.8, R * 0.48, R * 0.35, hair, {"y": HEAD_CY - R * 0.15, "z": R * 0.85})
			else:
				var c := Vector3(0, HEAD_CY + R * 0.46, R * 0.3)
				var e := Vector3(R * 1.3, R * 1.16, R * 1.18)
				ellipsoid(e.x, e.y, e.z, hair, {"x": c.x, "y": c.y, "z": c.z}, 22)
				for i in 36:
					var y := 1.0 - 1.65 * (i + 0.5) / 36.0
					var q := sqrt(1.0 - y * y)
					var a := i * 2.39996
					var d := Vector3(cos(a) * q, y, sin(a) * q)
					if d.z < -0.45 and d.y < 0.12:
						continue   # Gesicht freilassen
					tuft(0.041, 0.041, 0.041, _shade(hair, 0.95 + (i % 3) * 0.05), c + d * e * 0.96)
		"dreads":
			hs.call(1.06, 0.3, PI * 0.52)
			for i in 17:
				var d_phi := lerpf(1.2, TAU - 1.2, i / 16.0)
				var ln := 0.12 + (i * 7 % 5) * 0.014 + 0.05 * sin(PI * i / 16.0)
				var e := _pt(d_phi, 1.62, 1.12)
				var pts: Array[Vector3] = [_pt(d_phi, 1.4, 1.03), e, e + Vector3(e.x * 0.1, -ln * 0.5, e.z * 0.1), e + Vector3(e.x * 0.06, -ln, e.z * 0.06)]
				if not covered:
					pts.push_front(_pt(d_phi, 0.95, 1.08))
					pts.push_front(_pt(d_phi, 0.35, 1.03))
				strand(pts, 0.017, 0.014, _shade(hair, 0.9 + (i % 3) * 0.08))
		"pixie":
			hs.call(1.06, 0.3, PI * 0.52)
			for s: float in [-1.0, 1.0]:
				var pts: Array[Vector3] = [_pt(s * 1.35, 1.1, 1.05), _pt(s * 1.25, 1.5, 1.05), _pt(s * 1.15, 1.82, 1.04)]
				strand(pts, 0.026, 0.008, hair, 0.45)
			if not covered:
				for i in 5:
					var pts: Array[Vector3] = [_pt(0.95 - i * 0.1, 0.35 + i * 0.05, 1.06), _pt(0.45 - i * 0.22, 0.75, 1.1), _pt(-0.05 - i * 0.24, 1.12 - i * 0.02, 1.07)]
					strand(pts, 0.036, 0.012, _shade(hair, 0.95 + (i % 2) * 0.08), 0.5)
		"pony":
			hs.call(1.07, 0.3, PI * 0.5)
			back_shell.call(1.09, PI * 0.42, PI * 0.74)
			if not covered:
				for i in 9:
					var x := (i - 4) * 0.21
					var pts: Array[Vector3] = [_pt(x * 0.8, 0.45, 1.05), _pt(x, 0.85, 1.09), _pt(x, 1.13, 1.06)]
					strand(pts, 0.021, 0.016, _shade(hair, 0.95 + (i % 2) * 0.07), 0.5)
		"wellen":
			hs.call(1.07, 0.3, PI * 0.5)
			back_shell.call(1.08, PI * 0.42, PI * 0.72)
			for i in 11:
				var d_phi := lerpf(1.25, TAU - 1.25, i / 10.0)
				var e := _pt(d_phi, 1.55, 1.08)
				var side := Vector3(-e.z, 0, e.x).normalized() * 0.016
				var pts: Array[Vector3] = [_pt(d_phi, 1.4, 1.0), e]
				if not covered:
					pts = [_pt(d_phi, 0.75, 1.0), _pt(d_phi, 1.15, 1.05), e]
				for k in 4:
					var s := 1.0 if k % 2 == 0 else -1.0
					pts.append(Vector3(e.x * (1.03 - k * 0.03), e.y - 0.062 * (k + 1), e.z * (1.02 - k * 0.03)) + side * s + Vector3(e.x, 0, e.z) * 0.05 * s)
				strand(pts, 0.036, 0.022, _shade(hair, 0.93 + (i % 2) * 0.09))
		"zoepfe":
			hs.call(1.055, 0.28, PI * 0.52)
			for s: float in [-1.0, 1.0]:
				var pts: Array[Vector3] = [Vector3(s * R * 0.92, HEAD_CY - R * 0.2, R * 0.38), Vector3(s * R * 1.16, HEAD_CY - R * 0.75, R * 0.36), Vector3(s * R * 1.14, HEAD_CY - R * 1.55, R * 0.2)]
				braid(pts, 0.031, hair, Vector3(0, 0, 1))
		"flechtzopf":
			hs.call(1.055, 0.28, PI * 0.53)
			var pts: Array[Vector3] = [Vector3(0, HEAD_CY - R * 0.05, R * 1.04), Vector3(0, HEAD_CY - R * 0.8, R * 1.22), Vector3(0, HEAD_CY - R * 2.1, R * 1.2)]
			braid(pts, 0.04, hair, Vector3(1, 0, 0))
		"doppeldutt":
			hs.call(1.055, 0.28, PI * 0.5)
			if not covered:
				for s: float in [-1.0, 1.0]:
					var p := _pt(s * 1.75, 0.68, 1.22)
					sphere(0.05, hair, {"x": p.x, "y": p.y, "z": p.z}, 14)
					var q := _pt(s * 1.75, 0.68, 1.02)
					sphere(0.034, "#b23a32", {"x": q.x, "y": q.y, "z": q.z}, 10)
	# Bärte
	var beard := str(l.get("beard", "keiner"))
	# Oberlippe zwischen Nase und Mund (im Stil „toon“ sitzen beide tiefer)
	var mt := 2.02 if toon else 1.9
	if beard in ["schnurrbart", "vollbart", "langbart", "flechtbart"]:
		for s: float in [-1.0, 1.0]:
			strand([_pt(s * -0.03, mt - 0.05, 1.01), _pt(s * 0.13, mt - 0.02, 1.04), _pt(s * 0.29, mt + 0.09, 1.02)], 0.017, 0.007, _shade(hair, 0.95), 0.75)
	if beard == "kinnbart":
		ellipsoid(0.034, 0.026, 0.02, hair, _on_head(0, 2.38, 1.0))
	if beard in ["vollbart", "langbart", "flechtbart"]:
		shell(hair, _head_scale(1.04), FRONT - 1.35, 2.7, 2.1, 0.75, 16)
		for s: float in [-1.0, 1.0]:
			shell(hair, _head_scale(1.035), FRONT + s * 1.1 - 0.4, 0.8, 1.45, 0.75, 8)
	# C8
	match beard:
		"walross":
			for s: float in [-1.0, 1.0]:
				strand([_pt(s * -0.03, mt - 0.03, 1.02), _pt(s * 0.16, mt, 1.06), _pt(s * 0.33, mt + 0.14, 1.04), _pt(s * 0.38, mt + 0.32, 1.0)], 0.024, 0.014, hair, 0.65)
		"zwirbel":
			for s: float in [-1.0, 1.0]:
				strand([_pt(s * -0.02, mt - 0.02, 1.01), _pt(s * 0.17, mt + 0.03, 1.05), _pt(s * 0.36, mt + 0.02, 1.07), _pt(s * 0.47, mt - 0.12, 1.1), _pt(s * 0.4, mt - 0.22, 1.11)], 0.0125, 0.005, hair)
		"hufeisen", "henriquatre":
			for s: float in [-1.0, 1.0]:
				strand([_pt(s * -0.02, mt - 0.02, 1.01), _pt(s * 0.18, mt, 1.03), _pt(s * 0.31, mt + 0.16, 1.02), _pt(s * 0.33, mt + 0.38, 1.0), _pt(s * 0.3, 2.62, 1.0)], 0.0125, 0.011, hair, 0.8)
			if beard == "henriquatre":
				ellipsoid(0.034, 0.024, 0.02, hair, _on_head(0, 2.55, 0.98), 12)
		"unterlippe":
			ellipsoid(0.012, 0.013, 0.008, hair, _on_head(0, mt + 0.33, 1.0), 10)
		"koteletten":
			for s: float in [-1.0, 1.0]:
				shell(hair, _head_scale(1.05), FRONT + s * 1.13 - 0.3, 0.6, 1.4, 0.85, 8)
				ellipsoid(0.03, 0.026, 0.022, hair, _on_head(s * 0.98, 2.2, 0.97), 10)
		"kinnriemen":
			for s: float in [-1.0, 1.0]:
				strand([_pt(s * 1.42, 1.4, 1.0), _pt(s * 1.36, 1.8, 1.01), _pt(s * 1.12, 2.2, 1.01), _pt(s * 0.62, 2.48, 1.01), _pt(0, 2.56, 1.01)], 0.024, 0.024, hair, 0.35)
		"ziegenbart":
			var c := _pt(0, 2.45, 0.97)
			strand([c, c + Vector3(0, -0.03, -0.012), c + Vector3(0, -0.075, -0.016), c + Vector3(0, -0.12, -0.004)], 0.026, 0.008, hair)
		"langbart":
			# breiter Bart, läuft nach unten spitz zu
			for i in 7:
				var x := (i - 3) * 0.26
				var c := _pt(x, 2.3, 1.0)
				var ln := 0.17 - 0.016 * absf(i - 3) * absf(i - 3) * 0.7
				strand([c, c + Vector3(-c.x * 0.1, -ln * 0.4, -0.012), c + Vector3(-c.x * 0.5, -ln, 0.012)], 0.027, 0.014, _shade(hair, 0.94 + (i % 2) * 0.09))
		"flechtbart":
			var c := _pt(0, 2.45, 1.0)
			braid([c, c + Vector3(0, -0.06, -0.012), c + Vector3(0, -0.12, 0.0)], 0.026, hair, Vector3(1, 0, 0))
	# Brillen
	var glasses := str(l.get("glasses", "keine"))
	if glasses != "keine" and not glasses in ["rund", "eckig", "sonne"]:
		_glasses(glasses, toon)
	elif glasses != "keine":
		var ey := HEAD_CY + cos(1.52) * R * HEAD_SY
		var ez := -R * 1.045
		# Stil „toon“: Gläser vor den Augäpfeln, so groß wie die Augen
		var gk := 1.0
		var gx := 0.036 * KK
		if toon:
			var ec := _on_head(TOON_EYE_PHI, TOON_EYE_THETA, TOON_EYE_K)
			ey = ec.y
			ez = ec.z - TOON_EYE_R * 1.05
			gk = 1.75
			gx = absf(ec.x)
		var frame := "#151515" if glasses == "sonne" else ("#5a3a24" if glasses == "rund" else "#1c1c1e")
		for s: float in [-1.0, 1.0]:
			var x := s * gx
			if glasses == "eckig":
				torus(0.02 * KK * gk, 0.0028, frame, {"x": x, "y": ey, "z": ez, "rz": PI / 4.0, "sx": 1.28, "sy": 0.92}, TAU, 5, 4)
			else:
				torus(0.021 * KK * gk, 0.0026, frame, {"x": x, "y": ey, "z": ez}, TAU, 5, 16)
			if glasses == "sonne":
				ellipsoid(0.022 * KK * gk, 0.018 * KK * gk, 0.005, "#0d0f12", {"x": x, "y": ey, "z": ez})
			if toon:
				# Bügel vom Glasrand zum Ohr
				_temple(s, Vector3(s * (gx + 0.021 * KK * gk), ey + 0.004, ez + 0.002), 0.0022, frame)
			else:
				box(0.003, 0.004, 0.115, frame, {"x": s * R * HEAD_SX * 1.02, "y": ey + 0.004, "z": -R * 0.48})
		box(maxf(0.024, gx * 2.0 - 0.042 * KK * gk), 0.004, 0.004, frame, {"y": ey + 0.006, "z": ez - 0.003})
	# Kopfbedeckung
	var hw: String = l.get("headwearColor", "#1f2228")
	match str(l.get("headwear", "keine")):
		"cap":
			shell(hw, _with(_head_scale(1.1), {"rx": 0.14}), 0, TAU, 0, PI * 0.5)
			cyl(0.09, 0.09, 0.008, _shade(hw, 0.9), _with(_on_head(0, 1.22, 1.1), {"z": -R * 1.12, "rx": -0.12, "sz": 1.2}))
			sphere(0.012, _shade(hw, 0.8), {"y": HEAD_CY + R * HEAD_SY * 1.1})
		"muetze":
			shell(hw, _with(_head_scale(1.12), {"rx": 0.26}), 0, TAU, 0, PI * 0.5)
			torus(1, 0.16, _shade(hw, 0.85), {"y": HEAD_CY, "sx": R * HEAD_SX * 1.13, "sy": R * HEAD_SZ * 1.13, "sz": 0.12, "rx": PI / 2.0 + 0.26})
		"hut":
			cyl(0.092 * HK, 0.104 * HK, 0.1, hw, {"y": HEAD_CY + R * 0.82})
			cyl(0.106 * HK, 0.106 * HK, 0.022, _shade(hw, 0.55), {"y": HEAD_CY + R * 0.48})
			cyl(0.19 * HK, 0.19 * HK, 0.01, hw, {"y": HEAD_CY + R * 0.42, "sz": 0.92})
		"helm":
			# Stil „toon“: höher und flacher, damit die großen Augen (und die Schutzbrille) frei bleiben
			var up := 0.044 if toon else 0.0
			var hsy := R * HEAD_SY * (0.86 if toon else 1.17)
			shell(hw, _with(_head_scale(1.17), {"rx": 0.1, "y": HEAD_CY + up, "sy": hsy}), 0, TAU, 0, PI * 0.5)
			cyl(R * 1.32, R * 1.32, 0.012, hw, {"y": HEAD_CY + 0.008 + up, "z": -0.012}, 22)
			box(0.022, 0.026, 0.24 if not toon else 0.2, _shade(hw, 0.92), {"y": HEAD_CY + up + hsy - R * HEAD_SY * 0.02 - (0.006 if toon else 0.0)})
		"polizei":
			cyl(0.13 * HK, 0.116 * HK, 0.09, hw, {"y": HEAD_CY + R * 0.88}, 20)
			cyl(0.118 * HK, 0.118 * HK, 0.026, "#111111", {"y": HEAD_CY + R * 0.5}, 20)
			cyl(0.08 * HK, 0.08 * HK, 0.008, "#0c0c0c", {"y": HEAD_CY + R * 0.42, "z": -R * 0.98, "rx": -0.3, "sz": 0.75})
			sphere(0.014, "#d4af37", {"y": HEAD_CY + R * 0.72, "z": -R * 0.99}, 8)
		"kapuze":
			shell(str(l.get("topColor", "#333333")), _head_scale(1.2), PI / 2.0 - 2.35, 4.7, 0, PI * 0.74)
		"bommelmuetze":
			shell(hw, _with(_head_scale(1.12), {"rx": 0.22}), 0, TAU, 0, PI * 0.5)
			torus(1, 0.2, _shade(hw, 0.82), {"y": HEAD_CY + 0.004, "sx": R * HEAD_SX * 1.14, "sy": R * HEAD_SZ * 1.14, "sz": 0.14, "rx": PI / 2.0 + 0.22})
			for k in 3:
				shell(_shade(hw, 0.88), _with(_head_scale(1.125), {"rx": 0.22}), 0, TAU, 0.55 + k * 0.32, 0.05)
			sphere(0.042, _mix(hw, "#f2f0ea", 0.75), {"y": HEAD_CY + cos(0.22) * R * HEAD_SY * 1.12 + 0.025, "z": sin(0.22) * R * HEAD_SZ * 1.12}, 10)
		"schiebermuetze":
			# flache Schirmmütze: Deckel nach vorn gezogen, kurzer Schirm
			shell(hw, _with(_head_scale(1.09), {"rx": 0.18}), 0, TAU, 0, PI * 0.5)
			ellipsoid(R * HEAD_SX * 1.1, R * 0.38, R * 1.16, hw, {"y": HEAD_CY + R * HEAD_SY * 0.62, "z": -R * 0.12, "rx": 0.16}, 18)
			cyl(0.07 * HK, 0.07 * HK, 0.008, _shade(hw, 0.85), _with(_on_head(0, 1.2, 1.08), {"z": -R * 1.06, "rx": -0.2, "sz": 0.75}))
		"stirnband":
			torus(1, 0.1, hw, {"y": HEAD_CY + R * HEAD_SY * 0.3, "sx": R * HEAD_SX * 0.98, "sy": R * HEAD_SZ * 0.98, "sz": 0.24, "rx": PI / 2.0 + 0.2})
	# Headset / Kopfhörer
	var audio := str(l.get("audio", "keins"))
	if audio != "keins":
		var big := audio == "kopfhoerer"
		var band := "#1e1f22" if big else "#2a2c30"
		var hwk := str(l.get("headwear", "keine"))
		var k := 1.1 if hwk == "keine" or hwk == "kapuze" else 1.2
		torus(1, 0.05, band, {"y": HEAD_CY, "sx": R * HEAD_SX * (k + 0.04), "sy": R * HEAD_SY * k, "sz": 0.16}, PI, 6, 18)
		for s: float in [-1.0, 1.0]:
			if not big and s < 0.0:
				cyl(0.024, 0.024, 0.016, band, {"x": s * R * HEAD_SX * 1.06, "y": HEAD_CY, "rz": PI / 2.0})
				continue
			var rr := 0.046 if big else 0.032
			cyl(rr, rr, 0.036 if big else 0.024, band, {"x": s * R * HEAD_SX * (1.12 if big else 1.08), "y": HEAD_CY, "rz": PI / 2.0})
		if not big:
			var m := _on_head(0.18, 2.0, 1.12)
			stick(Vector3(R * HEAD_SX * 1.08, HEAD_CY - 0.012, -0.012), Vector3(m.x, m.y, m.z), 0.004, band)
			sphere(0.009, "#111111", m, 8)
	return finish()


## Gesammelte Teile nach Höhe auf zwei Meshes verteilen: Grundkörper mit Mitte unter y_cut ins zweite, dort um
## shift verschoben (anderer Bezugsknochen). Ergebnis [oben, unten]
func split_below(y_cut: float, shift: Vector3) -> Array:
	var up := HeadBuilder.new()
	var lo := HeadBuilder.new()
	_starts.append(_v.size())
	for p in _starts.size() - 1:
		var a := _starts[p]
		var e := _starts[p + 1]
		if e <= a:
			continue
		var cy := 0.0
		for i in range(a, e):
			cy += _v[i].y
		cy /= float(e - a)
		var dst := lo if cy < y_cut else up
		var off := shift if cy < y_cut else Vector3.ZERO
		for i in range(a, e):
			dst._v.append(_v[i] + off)
			dst._n.append(_n[i])
			dst._c.append(_c[i])
	_v = PackedVector3Array()
	_n = PackedVector3Array()
	_c = PackedColorArray()
	_starts = PackedInt32Array()
	return [up.finish(), lo.finish()]


## Gesammelte Teile als Mesh (Vertexfarben, Materialklasse im Alpha)
func finish() -> ArrayMesh:
	var dv := _deform(_v, _n, _shape)
	_v = dv[0]
	_n = dv[1]
	_shape = ""
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = _v
	arr[Mesh.ARRAY_NORMAL] = _n
	arr[Mesh.ARRAY_COLOR] = _c
	var mesh := ArrayMesh.new()
	if _v.size() > 0:
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_v = PackedVector3Array()
	_n = PackedVector3Array()
	_c = PackedColorArray()
	_starts = PackedInt32Array()
	return mesh


## Handgegenstände und Zubehör wie propMesh/BAG_GEO im Hauptspiel (zwischengespeichert)
static func prop_mesh(kind: String, color := "") -> ArrayMesh:
	var key := "prop|%s|%s" % [kind, color]
	if _cache.has(key):
		return _cache[key]
	var b := HeadBuilder.new()
	match kind:
		"phone":
			b.box(0.07, 0.14, 0.012, "#16181c")
			b.box(0.062, 0.126, 0.002, "#3b6fa8", {"z": -0.007})
		"cup":
			b.cyl(0.034, 0.028, 0.1, "#f2efe8", {}, 12)
			b.cyl(0.036, 0.031, 0.045, "#8a5a33", {"y": -0.005}, 12)
			b.cyl(0.037, 0.037, 0.008, "#1c1c1c", {"y": 0.052}, 12)
		"box":
			b.box(0.42, 0.3, 0.32, "#b98b56")
			b.box(0.425, 0.04, 0.325, "#d8c49c", {"y": 0.02})
		"rucksack":
			b.box(0.3, 0.4, 0.15, color)
			b.box(0.22, 0.16, 0.06, _shade(color, 0.85), {"y": -0.08, "z": -0.09})
			b.box(0.26, 0.07, 0.17, _shade(color, 0.92), {"y": 0.17})
		"shopping", "hand", "brief":
			# Tasche mit Griff; Ursprung = Griffpunkt in der Faust
			var dims: Vector4 = {"shopping": Vector4(0.28, 0.32, 0.13, 0.12), "hand": Vector4(0.24, 0.17, 0.09, 0.09), "brief": Vector4(0.36, 0.26, 0.09, 0.035)}[kind]
			b.box(dims.x, dims.y, dims.z, color, {"y": -dims.w - dims.y / 2.0})
			b.torus(dims.w * 0.75, 0.007, _shade(color, 0.7), {"y": -dims.w, "sy": 1.0 / 0.75}, PI, 5, 10)
		"bust":
			b.ellipsoid(0.07, 0.06, 0.05, color, {"x": -0.06}, 14)
			b.ellipsoid(0.07, 0.06, 0.05, color, {"x": 0.06}, 14)
	var m := b.finish()
	_cache[key] = m
	return m
