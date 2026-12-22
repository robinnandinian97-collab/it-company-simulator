class_name HeadBuilder
extends RefCounted
## Kopf aus dem Figurenbaukasten (G8) – Port von `buildHead`/`createHeadGroup` (src/world/characters/build.ts):
## Kopf, Ohren, Nase, Hals; Frisuren (kurz, Scheitel, Locken, Undercut, Glatze, Dutt, Pferdeschwanz, Bob, lang),
## Bärte, Brillen, Kopfbedeckungen (Cap, Mütze, Hut, Helm, Polizeimütze, Kapuze), Headset/Kopfhörer.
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
			idx.append_array([a, b, a + 1, b, b + 1, a + 1])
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
	# Bärte
	var beard := str(l.get("beard", "keiner"))
	if beard == "schnurrbart" or beard == "vollbart":
		capsule(0.012, 0.05, _shade(hair, 0.95), _with(_on_head(0, 1.9, 1.02), {"rz": PI / 2.0, "sy": 1.0}))
	if beard == "kinnbart":
		ellipsoid(0.034, 0.026, 0.02, hair, _on_head(0, 2.38, 1.0))
	if beard == "vollbart":
		shell(hair, _head_scale(1.04), FRONT - 1.35, 2.7, 2.1, 0.75)
		for s: float in [-1.0, 1.0]:
			shell(hair, _head_scale(1.035), FRONT + s * 1.1 - 0.4, 0.8, 1.45, 0.75)
	# Brillen
	var glasses := str(l.get("glasses", "keine"))
	if glasses != "keine":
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
			gx = ec.x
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
				stick(Vector3(s * (gx + 0.02 * KK * gk), ey + 0.004, ez + 0.004), Vector3(s * R * HEAD_SX * 0.99, ey + 0.002, 0.0), 0.0022, frame)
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
			shell(hw, _with(_head_scale(1.17), {"rx": 0.1}), 0, TAU, 0, PI * 0.5)
			cyl(R * 1.32, R * 1.32, 0.012, hw, {"y": HEAD_CY + 0.008, "z": -0.012}, 22)
			box(0.022, 0.026, 0.24, _shade(hw, 0.92), {"y": HEAD_CY + R * HEAD_SY * 1.15})
		"polizei":
			cyl(0.13 * HK, 0.116 * HK, 0.075, hw, {"y": HEAD_CY + R * 0.78}, 20)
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
