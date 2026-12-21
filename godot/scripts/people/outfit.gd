class_name Outfit
extends RefCounted
## C2: Kleidungsdetails und Accessoires am Körper – Aufsätze aus dem Kopf-Baukasten (Vertexfarben, gemeinsames
## Material), starr an zwei Knochen: „brust“ (DEF-spine.003: Kragen, Krawatte, Revers, Knopfleisten, Kapuze, Logo,
## Kette, Schal, Fliege, Kamera, Gurte) und „bauch“ (DEF-spine.001: Taschen, Bündchen, Gürtel des Mantels,
## Werkzeug- und Umhängetasche). Port der Details von buildTorso/buildPelvis (src/world/characters/build.ts),
## angepasst an die Oberfläche des Menschenmodells.
##
## Maße im Modellraum der GLB-Datei (Ruhelage, Blick +Z), vermessen am Körpermodell: Vorder-/Rückseite in der
## Mitte und halbe Breite je Höhe. Die Knochen-Skalierung (Körperbau, Stil „toon“) wirkt auf Körper und Aufsätze
## gleich, darum genügen die Maße der Ruhelage. Je Figur höchstens zwei zusätzliche Zeichenaufrufe; die Meshes
## werden je Aussehen zwischengespeichert.

## Vorderseite (z) in der Körpermitte je Höhe
const FRONT := [[0.94, 0.105], [1.0, 0.112], [1.08, 0.122], [1.16, 0.126], [1.24, 0.127], [1.32, 0.124], [1.38, 0.125], [1.42, 0.112], [1.46, 0.09], [1.5, 0.066], [1.54, 0.046]]
## Rückseite (z) in der Körpermitte je Höhe
const BACK := [[0.94, -0.115], [1.0, -0.118], [1.08, -0.093], [1.16, -0.088], [1.24, -0.096], [1.3, -0.132], [1.38, -0.154], [1.46, -0.158], [1.52, -0.146]]
## halbe Breite (x) je Höhe
const HALF_W := [[0.94, 0.156], [1.0, 0.148], [1.08, 0.128], [1.16, 0.122], [1.24, 0.138], [1.32, 0.16], [1.4, 0.166], [1.46, 0.15]]
## Halsansatz
const NECK_Y := 1.5
const NECK_Z := -0.03

static var _cache := {}


static func _lerp_table(t: Array, y: float) -> float:
	if y <= t[0][0]:
		return t[0][1]
	for i in range(1, t.size()):
		if y <= t[i][0]:
			var k: float = (y - t[i - 1][0]) / (t[i][0] - t[i - 1][0])
			return lerpf(t[i - 1][1], t[i][1], k)
	return t[-1][1]


static func front(y: float) -> float:
	return _lerp_table(FRONT, y)


static func back(y: float) -> float:
	return _lerp_table(BACK, y)


static func half_w(y: float) -> float:
	return _lerp_table(HALF_W, y)


## Aufsatz-Mesh für ein Aussehen; part = "brust" oder "bauch", origin = Knochen in der Ruhelage (Modellraum)
static func mesh(look: Dictionary, part: String, origin: Vector3, skin_tones: Array) -> ArrayMesh:
	var key := "%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s" % [part, look.get("top", ""), look.get("topColor", ""), look.get("top2", ""), look.get("logo", false), look.get("extra", ""), look.get("neck", ""), look.get("neckColor", ""), look.get("figure", ""), look.get("bottom", ""), look.get("bottomColor", ""), look.get("headwear", ""), look.get("skin", 0)]
	if _cache.has(key):
		return _cache[key]
	var o := Outfit.new()
	o.b = HeadBuilder.new()
	o.l = look
	o.origin = origin
	o.skin = skin_tones[clampi(int(look.get("skin", 2)), 0, skin_tones.size() - 1)]
	o.b._skin = o.skin
	if part == "brust":
		o._chest()
	else:
		o._waist()
	var m := o.b.finish()
	_cache[key] = m
	return m


var b: HeadBuilder
var l: Dictionary
var origin := Vector3.ZERO
var skin := ""


## Transformation im Modellraum → relativ zum Knochen
func _t(x: float, y: float, z: float, extra := {}) -> Dictionary:
	var d := {"x": x - origin.x, "y": y - origin.y, "z": z - origin.z}
	d.merge(extra, true)
	return d


func _p(x: float, y: float, z: float) -> Vector3:
	return Vector3(x, y, z) - origin


## Vorderseite an (x, y): Querschnitt als Superellipse zwischen Vorder-/Rückseite, Brust (feminin) etwas weiter vorn
func _fz(y: float, x := 0.0) -> float:
	var zf := front(y)
	var zb := back(y)
	var q := clampf(absf(x) / half_w(y), 0.0, 0.98)
	var z := (zf + zb) * 0.5 + (zf - zb) * 0.5 * pow(1.0 - pow(q, 4.0), 0.25)
	if str(l.get("figure", "m")) == "w":
		z += (0.024 if absf(x) > 0.025 else 0.022) * clampf(1.0 - absf(y - 1.35) / 0.09, 0.0, 1.0)
	return z


## Rückseite an (x, y)
func _bz(y: float, x := 0.0) -> float:
	var zf := front(y)
	var zb := back(y)
	var q := clampf(absf(x) / half_w(y), 0.0, 0.98)
	return (zf + zb) * 0.5 - (zf - zb) * 0.5 * pow(1.0 - pow(q, 4.0), 0.25)


## Gurt/Kette entlang der Oberfläche von (x0, y0) nach (x1, y1), vorn oder hinten; start = fester Anfangspunkt
func _line(x0: float, y0: float, x1: float, y1: float, r: float, color: Variant, on_front := true, start: Variant = null, steps := 7) -> void:
	var prev: Vector3 = start if start != null else Vector3.ZERO
	for i in range(0 if start == null else 1, steps + 1):
		var k := float(i) / steps
		var x := lerpf(x0, x1, k)
		var y := lerpf(y0, y1, k)
		var z := (_fz(y, x) + r + 0.004) if on_front else (_bz(y, x) - r - 0.004)
		var cur := _p(x, y, z)
		if i > 0 or start != null:
			b.stick(prev, cur, r, color)
		prev = cur


## Akzentfarbe: dunkle Stoffe aufhellen, helle abdunkeln (Taschen, Revers, Nähte bleiben sichtbar)
static func _acc(hex: String, f := 0.8) -> Color:
	var c := Color(hex)
	if c.get_luminance() < 0.22:
		return c.lerp(Color.WHITE, (1.0 - f) * 1.3).srgb_to_linear()
	return HeadBuilder._shade(hex, f)


## Ring um den Rumpf (Bündchen, Streifen, Gürtel) in Höhe y
func _band(y: float, h: float, color: Variant, grow := 1.05) -> void:
	var zf := front(y)
	var zb := back(y)
	b.cyl(1.0, 1.0, h, color, _t(0.0, y, (zf + zb) * 0.5, {"sx": half_w(y) * grow, "sz": (zf - zb) * 0.5 * grow}), 20)


## Kragen um den Halsansatz (Torus)
func _collar(color: Variant, tube := 0.013, r := 0.072) -> void:
	tube *= 1.35
	b.torus(r, tube, color, _t(0.0, NECK_Y, NECK_Z, {"rx": PI / 2.0 + 0.32, "sz": 0.95}), TAU, 6, 20)


## Streifen auf der Vorderseite von y0 bis y1 (Knopfleiste, Reißverschluss)
func _strip(y0: float, y1: float, w: float, color: Variant, x := 0.0, lift := 0.004) -> void:
	var n := 4
	for i in n:
		var ya := lerpf(y0, y1, float(i) / n)
		var yb := lerpf(y0, y1, float(i + 1) / n)
		var a := _p(x, ya, _fz(ya, x) + lift)
		var c := _p(x, yb, _fz(yb, x) + lift)
		var mid := (a + c) * 0.5
		var len := a.distance_to(c)
		var tilt := atan2(c.z - a.z, c.y - a.y)
		b.box(maxf(w * 1.3, 0.011), len + 0.002, 0.008, color, {"x": mid.x, "y": mid.y, "z": mid.z, "rx": tilt})


func _button(x: float, y: float, color: Variant, r := 0.0065) -> void:
	r *= 1.4
	b.sphere(r, color, _t(x, y, _fz(y, x) + 0.004 + r * 0.3), 8)


## flaches Teil auf der Vorderseite (Tasche, Abzeichen, Logo)
func _patch(x: float, y: float, w: float, h: float, color: Variant, lift := 0.004, d := 0.008) -> void:
	var z0 := _fz(y + h * 0.5, x)
	var z1 := _fz(y - h * 0.5, x)
	b.box(w, h, d, color, _t(x, y, (z0 + z1) * 0.5 + lift, {"rx": atan2(z0 - z1, h)}))


# ------------------------------------------------------------------ Brust (DEF-spine.003)

func _chest() -> void:
	var top := str(l.get("top", "hoodie"))
	var tc := str(l.get("topColor", "#333333"))
	var t2 := str(l.get("top2", "#333333"))
	var neck := str(l.get("neck", "keins"))
	match top:
		"hoodie":
			# Kapuze im Nacken, Kordeln
			b.ellipsoid(0.115, 0.07, 0.06, HeadBuilder._shade(tc, 0.88), _t(0.0, 1.46, back(1.46) + 0.01, {"rx": -0.35}), 14)
			_collar(HeadBuilder._shade(tc, 0.9), 0.016, 0.07)
			for s: float in [-1.0, 1.0]:
				b.cyl(0.0045, 0.0045, 0.1, "#d8dadf", _t(s * 0.03, 1.39, _fz(1.39) + 0.008, {"rx": 0.1}), 6)
				b.sphere(0.007, "#d8dadf", _t(s * 0.03, 1.338, _fz(1.34) + 0.012), 6)
		"tshirt":
			_collar(HeadBuilder._shade(tc, 0.85), 0.011, 0.07)
		"bauchfrei":
			_collar(HeadBuilder._shade(tc, 0.85), 0.009, 0.074)
		"polo", "hemd", "bluse":
			var cc: Variant = HeadBuilder._shade(tc, 0.92) if top == "polo" else tc
			_collar(cc, 0.012, 0.07)
			for s: float in [-1.0, 1.0]:
				b.box(0.06, 0.03, 0.008, cc, _t(s * 0.036, 1.468, _fz(1.468) + 0.012, {"rz": s * 0.5, "rx": -0.55}))
			var pl := 0.1 if top == "polo" else 0.3
			_strip(1.46 - pl, 1.455, 0.022, HeadBuilder._shade(tc, 0.9))
			var ys := [1.43, 1.39] if top == "polo" else [1.42, 1.35, 1.28, 1.21]
			for y: float in ys:
				_button(0.0, y, "#e8e8e8", 0.0055)
			if top == "hemd":
				_patch(0.07, 1.36, 0.055, 0.06, HeadBuilder._shade(tc, 0.9))
		"anzug":
			# Hemd im V-Ausschnitt, Revers
			_strip(1.3, 1.47, 0.07, "#eef0f2", 0.0, 0.002)
			for s: float in [-1.0, 1.0]:
				var a := _p(s * 0.032, 1.47, _fz(1.47) + 0.008)
				var c := _p(s * 0.072, 1.29, _fz(1.29, s * 0.07) + 0.008)
				var mid := (a + c) * 0.5
				b.box(0.036, a.distance_to(c), 0.008, _acc(tc, 0.72), {"x": mid.x, "y": mid.y, "z": mid.z, "rz": atan2(c.x - a.x, a.y - c.y), "rx": -0.15})
			_collar("#eef0f2", 0.009, 0.066)
		"arbeitsjacke":
			_collar(HeadBuilder._shade(tc, 0.85), 0.015, 0.072)
			for s: float in [-1.0, 1.0]:
				_patch(s * 0.075, 1.35, 0.07, 0.065, _acc(tc, 0.78))
				_button(s * 0.075, 1.375, HeadBuilder._shade(tc, 0.6), 0.005)
			_strip(1.22, 1.46, 0.008, "#7c8288", 0.0, 0.006)
		"warnweste":
			_band(1.255, 0.03, "#dfe4e8", 1.07)
		"mantel":
			_collar(HeadBuilder._shade(tc, 0.9), 0.02, 0.074)
			for s: float in [-1.0, 1.0]:
				var a := _p(s * 0.035, 1.47, _fz(1.47) + 0.004)
				var c := _p(s * 0.075, 1.31, _fz(1.31, s * 0.075) + 0.004)
				var mid := (a + c) * 0.5
				b.box(0.045, a.distance_to(c), 0.006, HeadBuilder._shade(tc, 0.7), {"x": mid.x, "y": mid.y, "z": mid.z, "rz": atan2(c.x - a.x, a.y - c.y), "rx": -0.15})
				_button(s * 0.045, 1.25, HeadBuilder._shade(tc, 0.5), 0.0085)
		"uniform":
			_collar(t2, 0.012, 0.07)
			_patch(-0.07, 1.36, 0.11, 0.028, "#e8ecf0")
			b.sphere(0.012, "#d4af37", _t(0.075, 1.4, _fz(1.4, 0.075) + 0.006), 8)
			b.box(0.045, 0.07, 0.03, "#111111", _t(-0.09, 1.42, _fz(1.42, 0.09) - 0.004))
			b.cyl(0.004, 0.004, 0.06, "#111111", _t(-0.1, 1.48, _fz(1.42, 0.09) - 0.004), 6)
		"strickjacke":
			_strip(1.2, 1.45, 0.05, t2, 0.0, 0.003)
			for y: float in [1.4, 1.33, 1.26, 1.2]:
				_button(0.034, y, HeadBuilder._shade(tc, 0.6), 0.0065)
			_collar(tc, 0.011, 0.07)
		"collegejacke":
			_collar(t2, 0.014, 0.07)
			_patch(-0.075, 1.35, 0.05, 0.05, t2)
			for y: float in [1.42, 1.34, 1.26]:
				_button(0.0, y, "#e8e8e8", 0.0065)
		"trainingsjacke":
			_collar(tc, 0.014, 0.07)
			_strip(1.2, 1.47, 0.008, "#c0c4c8", 0.0, 0.006)
			for s: float in [-1.0, 1.0]:
				_strip(1.22, 1.44, 0.008, "#eceff2", s * 0.11, 0.003)
		"weste":
			# Steppweste: Stehkragen, Steppnähte, Reißverschluss
			_collar(tc, 0.018, 0.074)
			for y: float in [1.27, 1.35, 1.43]:
				_band(y, 0.006, HeadBuilder._shade(tc, 0.7), 1.03 if y < 1.4 else 1.01)
			_strip(1.2, 1.46, 0.007, HeadBuilder._shade(tc, 0.55), 0.0, 0.006)
		"kleid":
			_collar(HeadBuilder._shade(tc, 0.88), 0.008, 0.075)
	if bool(l.get("logo", false)) and not top in ["anzug", "kleid"]:
		var lx := 0.075
		_patch(lx, 1.37, 0.046, 0.034, "#dfe6ee", 0.006)
		_patch(lx, 1.372, 0.037, 0.025, Color("#3b8cff").srgb_to_linear(), 0.008)
		_patch(lx, 1.345, 0.014, 0.01, "#dfe6ee", 0.006)
	# Krawatte zum Anzug (außer mit Fliege oder Schal)
	if top == "anzug" and neck != "fliege":
		_strip(1.29, 1.45, 0.026, t2, 0.0, 0.007)
		b.box(0.032, 0.024, 0.016, HeadBuilder._shade(t2, 0.8), _t(0.0, 1.462, _fz(1.462) + 0.009))
		b.box(0.034, 0.03, 0.008, t2, _t(0.0, 1.29, _fz(1.29) + 0.011, {"rz": PI / 4.0}))
	# Hals: Schal, Fliege
	var nc := str(l.get("neckColor", "#b23a32"))
	if neck == "schal":
		b.torus(0.088, 0.04, nc, _t(0.0, NECK_Y - 0.012, NECK_Z + 0.004, {"rx": PI / 2.0 + 0.42, "sz": 1.0}), TAU, 8, 22)
		var sy0 := 1.45
		var sy1 := 1.25
		var za := _fz(sy0, 0.05) + 0.03
		var zb2 := _fz(sy1, 0.06) + 0.016
		b.box(0.064, sy0 - sy1, 0.024, HeadBuilder._shade(nc, 0.92), _t(0.052, (sy0 + sy1) * 0.5, (za + zb2) * 0.5, {"rz": 0.06, "rx": atan2(za - zb2, sy0 - sy1)}))
		for i in 4:
			b.box(0.012, 0.022, 0.026, HeadBuilder._shade(nc, 0.78), _t(0.03 + i * 0.015, sy1 - 0.012, zb2 + 0.002, {"rz": 0.06}))
	elif neck == "fliege":
		var fy := 1.468
		var fz := _fz(fy) + 0.016
		for s: float in [-1.0, 1.0]:
			b.ellipsoid(0.026, 0.017, 0.008, nc, _t(s * 0.022, fy, fz, {"rz": s * 0.25}), 8)
		b.sphere(0.009, HeadBuilder._shade(nc, 0.75), _t(0.0, fy, fz + 0.002), 6)
	# Accessoires
	var extra := str(l.get("extra", "keins"))
	if extra == "kette":
		# Kette liegt auf der Brust: vom Nacken seitlich am Hals vorbei zum Anhänger
		for s: float in [-1.0, 1.0]:
			var prev := _p(s * 0.06, 1.5, NECK_Z - 0.03)
			for i in range(1, 6):
				var k := i / 5.0
				var x := s * 0.06 * (1.0 - k * k)
				var y := lerpf(1.49, 1.395, k)
				var cur := _p(x, y, maxf(_fz(y, x) + 0.005, NECK_Z + 0.05))
				b.stick(prev, cur, 0.005, "#d6b14a")
				prev = cur
		b.sphere(0.013, "#e8c440", _t(0.0, 1.385, _fz(1.385) + 0.012), 8)
	if extra == "umhaengetasche":
		# Gurt diagonal über Brust und Rücken (rechte Schulter → linke Hüfte)
		var top_pt := _p(-0.095, 1.485, -0.02)
		_line(-0.085, 1.45, 0.125, 1.13, 0.009, "#4a3426", true, top_pt)
		_line(-0.085, 1.45, 0.125, 1.13, 0.009, "#4a3426", false, top_pt)
	if extra == "kamera":
		var ky := 1.31
		var kz := _fz(ky) + 0.032
		b.box(0.1, 0.064, 0.05, "#1d1f22", _t(0.0, ky, kz))
		b.cyl(0.022, 0.024, 0.04, "#2a2c30", _t(0.0, ky - 0.002, kz + 0.04, {"rx": PI / 2.0}), 12)
		b.cyl(0.016, 0.016, 0.004, "#5a7aa0", _t(0.0, ky - 0.002, kz + 0.061, {"rx": PI / 2.0}), 12)
		b.box(0.02, 0.012, 0.012, "#c8ccd0", _t(0.03, ky + 0.036, kz))
		for s: float in [-1.0, 1.0]:
			_line(s * 0.05, ky + 0.03, s * 0.062, 1.47, 0.0045, "#2a2c30", true, _p(s * 0.05, ky + 0.02, kz - 0.01), 5)


# ------------------------------------------------------------------ Bauch (DEF-spine.001)

func _waist() -> void:
	var top := str(l.get("top", "hoodie"))
	var tc := str(l.get("topColor", "#333333"))
	var t2 := str(l.get("top2", "#333333"))
	match top:
		"hoodie":
			_patch(0.0, 1.1, 0.19, 0.075, HeadBuilder._shade(tc, 0.76), 0.002, 0.006)
		"polo", "hemd", "bluse":
			if top != "polo":
				_strip(1.03, 1.16, 0.022, HeadBuilder._shade(tc, 0.9))
				_button(0.0, 1.14, "#e8e8e8", 0.0055)
				_button(0.0, 1.07, "#e8e8e8", 0.0055)
		"anzug":
			_strip(1.04, 1.18, 0.006, HeadBuilder._shade(tc, 0.7), 0.0, 0.003)
			for y: float in [1.15, 1.08]:
				_button(0.0, y, "#111111", 0.007)
			for s: float in [-1.0, 1.0]:
				_patch(s * 0.08, 1.06, 0.07, 0.012, _acc(tc, 0.72), 0.005)
		"arbeitsjacke":
			_band(1.12, 0.024, "#c9d0d6", 1.07)
			_strip(1.0, 1.2, 0.008, "#7c8288", 0.0, 0.006)
			_band(0.985, 0.03, HeadBuilder._shade(tc, 0.85), 1.06)
		"warnweste":
			_band(1.13, 0.03, "#dfe4e8", 1.07)
		"mantel":
			_band(1.02, 0.035, _acc(tc, 0.72), 1.08)
			for s: float in [-1.0, 1.0]:
				for y: float in [1.17, 1.09]:
					_button(s * 0.045, y, HeadBuilder._shade(tc, 0.5), 0.0085)
		"uniform":
			_band(1.0, 0.034, "#16181c", 1.07)
			b.box(0.035, 0.022, 0.01, "#b9bcc0", _t(0.0, 1.0, front(1.0) + 0.012))
		"strickjacke":
			_strip(1.0, 1.2, 0.05, t2, 0.0, 0.003)
			_button(0.034, 1.13, HeadBuilder._shade(tc, 0.6), 0.0065)
			_button(0.034, 1.06, HeadBuilder._shade(tc, 0.6), 0.0065)
			_band(0.985, 0.03, HeadBuilder._shade(tc, 0.85), 1.06)
		"collegejacke":
			_band(0.985, 0.035, t2, 1.06)
			_button(0.0, 1.18, "#e8e8e8", 0.0065)
			_button(0.0, 1.1, "#e8e8e8", 0.0065)
		"trainingsjacke":
			_strip(1.0, 1.21, 0.008, "#c0c4c8", 0.0, 0.006)
			_band(0.985, 0.03, HeadBuilder._shade(tc, 0.85), 1.06)
		"weste":
			for y: float in [1.03, 1.11, 1.19]:
				_band(y, 0.006, HeadBuilder._shade(tc, 0.7), 1.04)
			_strip(0.99, 1.2, 0.007, HeadBuilder._shade(tc, 0.55), 0.0, 0.006)
			_band(0.985, 0.022, HeadBuilder._shade(tc, 0.85), 1.06)
		"kleid":
			# Taillenband
			_band(1.07, 0.028, HeadBuilder._shade(tc, 0.8), 1.05)
	# Rock und Kleid: ausgestellter Saum über den Oberschenkeln
	if top == "kleid" or str(l.get("bottom", "")) == "rock":
		var sc := tc if top == "kleid" else str(l.get("bottomColor", "#333333"))
		var yt := 0.99
		var yb := 0.72
		var zc := (front(0.96) + back(0.96)) * 0.5
		b.cyl(1.0, 1.6, yt - yb, sc, _t(0.0, (yt + yb) * 0.5, zc, {"sx": half_w(0.96) * 1.05, "sz": (front(0.96) - back(0.96)) * 0.5 * 1.08}), 22)
		b.cyl(1.6, 1.62, 0.02, HeadBuilder._shade(sc, 0.8), _t(0.0, yb + 0.01, zc, {"sx": half_w(0.96) * 1.05, "sz": (front(0.96) - back(0.96)) * 0.5 * 1.08}), 22)
	var extra := str(l.get("extra", "keins"))
	var hx := half_w(0.96)
	if extra == "werkzeugtasche":
		b.box(0.1, 0.15, 0.09, "#2b2622", _t(-(hx + 0.04), 0.95, 0.0))
		b.box(0.104, 0.04, 0.094, "#3a332d", _t(-(hx + 0.04), 1.01, 0.0))
		b.cyl(0.008, 0.008, 0.08, "#d23b2f", _t(-(hx + 0.025), 1.05, 0.02), 6)
		b.cyl(0.008, 0.008, 0.07, "#f0c419", _t(-(hx + 0.055), 1.045, -0.01), 6)
		b.box(0.006, 0.06, 0.018, "#9aa0a6", _t(-(hx + 0.04), 1.05, -0.02))
	if extra == "umhaengetasche":
		b.box(0.22, 0.16, 0.06, "#5b3f2c", _t(hx + 0.03, 0.97, 0.01, {"ry": PI / 2.0 - 0.15, "rz": 0.0}))
		b.box(0.224, 0.07, 0.064, "#4a3426", _t(hx + 0.031, 1.025, 0.01, {"ry": PI / 2.0 - 0.15}))
