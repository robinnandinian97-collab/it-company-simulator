class_name FacadeKit
extends RefCounted
## Fassaden-Bausatz (G6, GRAPHICS_UPGRADE.md Abschnitt 26). Baut die Außenwände der Stadtgebäude als echte Geometrie:
##   - Wand mit Fensteröffnungen (Rechteck-Subtraktion je Seite), Sockel, Gesims über dem Erdgeschoss
##   - Fenster: Laibung, Rahmen, Sprosse/Kämpfer, Fensterbank, Scheibe mit Raumtiefe (interior.gdshader)
##   - Haustür mit Vordach und Stufe (Haus, Mehrfamilienhaus), Glasportal (Bürohaus), Balkone (Mehrfamilienhaus),
##     Bürofensterbänder, Schaufenster mit Ladeninnerem, Rahmen, Tür, gestreifter Markise und Ladenschild
## Zusammengefasst je Stadtblock (wenige Draw Calls); in der Ferne übernimmt die bisherige Texturbox (LOD).
## Daten: city.buildings/plots (world.json), shopfronts (streetscape.json) – Vorbild src/world/rooms/streetscape.ts.

const STYLE := {
	"wohn": {"bay": 3.0, "w": 1.2, "h": 1.4, "sill": 0.9, "depth": 0.16, "frame": Color("f1efe9"), "mullion": true, "transom": false},
	"geschaeft": {"bay": 3.0, "w": 1.6, "h": 1.6, "sill": 0.8, "depth": 0.16, "frame": Color("e9e9e6"), "mullion": true, "transom": true},
	"buero": {"bay": 1.5, "w": 1.38, "h": 1.75, "sill": 0.75, "depth": 0.1, "frame": Color("3b4148"), "mullion": false, "transom": false},
}
const AWNINGS_LIGHT := 0.5

class Chunk:
	var center := Vector3.ZERO
	var wall := CityMesh.new()
	var trim := CityMesh.new()
	var metal := CityMesh.new()
	var stone := CityMesh.new()
	var glass_home := CityMesh.new()
	var glass_office := CityMesh.new()
	var glass_shop := CityMesh.new()
	var glass_plain := CityMesh.new()
	var awning := CityMesh.new()
	var far := {}               ## Material-Schlüssel der Fernbox → CityMesh
	var labels: Array = []      ## [text, pos, rot_y, size]

var chunks := {}               ## Block-ID → Chunk
var stats := {"buildings": 0, "windows": 0, "shops": 0, "balconies": 0, "doors": 0, "gates": 0}
var shops_by_building := {}    ## Gebäude-ID → [Schaufenster …]


func _chunk(key: String, center: Vector3) -> Chunk:
	if not chunks.has(key):
		var c := Chunk.new()
		c.center = center
		chunks[key] = c
	return chunks[key]


## Seite eines Rechtecks: Ursprung (along = 0 an a_min), Richtung entlang, nach außen
static func side_info(r: Dictionary, side: String) -> Dictionary:
	match side:
		"s":
			return {"face": float(r.minZ), "a0": float(r.minX), "a1": float(r.maxX), "u": Vector3.RIGHT, "n": Vector3.FORWARD, "horizontal": true}
		"n":
			return {"face": float(r.maxZ), "a0": float(r.minX), "a1": float(r.maxX), "u": Vector3.RIGHT, "n": Vector3.BACK, "horizontal": true}
		"w":
			return {"face": float(r.minX), "a0": float(r.minZ), "a1": float(r.maxZ), "u": Vector3.BACK, "n": Vector3.LEFT, "horizontal": false}
		_:
			return {"face": float(r.maxX), "a0": float(r.minZ), "a1": float(r.maxZ), "u": Vector3.BACK, "n": Vector3.RIGHT, "horizontal": false}


## Weltpunkt auf einer Seite: along (m), y, Abstand d nach außen
static func at(si: Dictionary, along: float, y: float, d: float) -> Vector3:
	var n: Vector3 = si.n
	if si.horizontal:
		return Vector3(along, y, float(si.face)) + n * d
	return Vector3(float(si.face), y, along) + n * d


## Quader entlang einer Seite (along a0..a1, Höhe y0..y1, Abstand d0..d1 nach außen)
func _box_along(m: CityMesh, si: Dictionary, a0: float, a1: float, y0: float, y1: float, d0: float, d1: float, col: Color, bottom := true) -> void:
	var p0 := at(si, a0, y0, d0)
	var p1 := at(si, a1, y1, d1)
	m.box(minf(p0.x, p1.x), minf(p0.y, p1.y), minf(p0.z, p1.z), maxf(p0.x, p1.x), maxf(p0.y, p1.y), maxf(p0.z, p1.z), col, bottom)


func _far(c: Chunk, key: String) -> CityMesh:
	if not c.far.has(key):
		c.far[key] = CityMesh.new()
	return c.far[key]


## ---------------------------------------------------------------- Gebäude
## style: wohn | geschaeft | buero; opts: {block, entrance (Vector2, nur Kundengebäude), shops (Array)}
func add_building(bd: Dictionary, style: String, wall_col: Color, block_key: String, block_center: Vector3, far_key: String, opts := {}) -> void:
	var c := _chunk(block_key, block_center)
	var r: Dictionary = bd.rect
	var h: float = bd.height
	# Ferne: bisherige Texturbox (Fensterraster) mit Sockel
	_far(c, far_key).box(r.minX, 0.0, r.minZ, r.maxX, h, r.maxZ)
	_far(c, "curb").box(r.minX - 0.04, 0.0, r.minZ - 0.04, r.maxX + 0.04, 0.5, r.maxZ + 0.04)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(str(bd.id))
	var floors := maxi(1, int(bd.floors))
	var fh := h / floors
	var st: Dictionary = STYLE[style]
	var front := str(bd.get("front", "s"))
	var type := str(bd.type)
	stats.buildings += 1
	for side in ["s", "n", "w", "e"]:
		var si := side_info(r, side)
		var length := float(si.a1) - float(si.a0)
		var openings: Array = []   ## {a0, a1, y0, y1, kind}
		var is_front: bool = side == front
		# Türen/Läden auf der Front
		var door_zone := Vector2(INF, -INF)
		if is_front:
			door_zone = _entrance(c, bd, si, rng, opts)
		var shop_spans: Array = []
		if is_front and style == "geschaeft":
			for s in shops_by_building.get(str(bd.id), []):
				shop_spans.append(Vector2(float(s.from), float(s.to)))
		var plot_entrance: Variant = opts.get("entrance")
		var bays := maxi(1, int(round(length / float(st.bay))))
		var bw := length / bays
		if length < 2.6:
			bays = 0
		for f in floors:
			for k in bays:
				var mid := float(si.a0) + (k + 0.5) * bw
				var ww: float = minf(float(st.w), bw - 0.5)
				var wh: float = float(st.h)
				var y0 := f * fh + float(st.sill)
				if f == 0 and style != "buero":
					y0 = minf(y0, 0.8)
				if y0 + wh > (f + 1) * fh - 0.35:
					wh = (f + 1) * fh - 0.35 - y0
				if wh < 0.6:
					continue
				var a0 := mid - ww / 2.0
				var a1 := mid + ww / 2.0
				if f == 0:
					if a1 > door_zone.x - 0.3 and a0 < door_zone.y + 0.3:
						continue
					if shop_spans.any(func(sp: Vector2) -> bool: return a1 > sp.x - 0.2 and a0 < sp.y + 0.2):
						continue
					if plot_entrance is Vector2 and is_front and absf(mid - ((plot_entrance as Vector2).x if si.horizontal else (plot_entrance as Vector2).y)) < 5.2:
						continue
				# Mehrfamilienhaus: Balkontür in jeder zweiten Achse der Front ab dem 1. OG
				var kind := "win"
				if is_front and type == "mehrfamilienhaus" and f >= 1 and k % 2 == 1:
					kind = "balcony"
					a0 = mid - 0.55
					a1 = mid + 0.55
					y0 = f * fh + 0.05
					wh = 2.2
				openings.append({"a0": a0, "a1": a1, "y0": y0, "y1": y0 + wh, "kind": kind, "floor": f})
		for sp in shop_spans:
			openings.append({"a0": sp.x + 0.05, "a1": sp.y - 0.05, "y0": 0.0, "y1": 2.75, "kind": "shop", "floor": 0})
		_wall(c, si, length, h, openings, wall_col, style)
		for o in openings:
			_opening(c, si, o, st, style, rng, bd)
		# Gesims über dem Erdgeschoss (Wohn-/Geschäftshäuser mit mehreren Geschossen)
		if floors > 1 and style != "buero":
			_box_along(c.stone, si, float(si.a0) - 0.05, float(si.a1) + 0.05, fh - 0.12, fh + 0.04, 0.0, 0.07, Color(0.86, 0.85, 0.82))
		# Fallrohre an den Ecken der Giebelhäuser
		if bd.gable and side in ["s", "n"]:
			for a in [float(si.a0) + 0.18, float(si.a1) - 0.18]:
				var p := at(si, a, 0.0, 0.1)
				c.metal.cyl(p, p + Vector3(0, h - 0.1, 0), 0.045, 6, Color(0.42, 0.44, 0.46))
		if style == "geschaeft" and is_front:
			for sp in shops_by_building.get(str(bd.id), []):
				_shopfront(c, si, sp)


## Halle (Wände bleiben Texturbox): Sektionaltor mit Zarge und Seitentür an der Front (wie gate() im Hauptspiel)
func add_hall(bd: Dictionary, block_key: String, block_center: Vector3) -> void:
	var c := _chunk(block_key, block_center)
	var si := side_info(bd.rect, str(bd.get("front", "s")))
	var mid := (float(si.a0) + float(si.a1)) / 2.0
	var len := float(si.a1) - float(si.a0)
	var along := mid + len * 0.2
	var w := 4.5
	# Torblatt: Lamellen hell/dunkel
	for k in 21:
		var y0 := k * 0.2
		_face(c.metal, si, along - w / 2.0, along + w / 2.0, y0, y0 + 0.2, 0.04, Color(0.7, 0.72, 0.74) if k % 2 == 0 else Color(0.62, 0.64, 0.67))
	_box_along(c.trim, si, along - w / 2.0 - 0.15, along - w / 2.0, 0.0, 4.35, 0.0, 0.12, Color("d0a020"))
	_box_along(c.trim, si, along + w / 2.0, along + w / 2.0 + 0.15, 0.0, 4.35, 0.0, 0.12, Color("d0a020"))
	_box_along(c.trim, si, along - w / 2.0 - 0.15, along + w / 2.0 + 0.15, 4.2, 4.5, 0.0, 0.14, Color("5a646e"))
	var dx := mid - len * 0.2
	_box_along(c.trim, si, dx - 0.55, dx + 0.55, 0.0, 2.2, 0.0, 0.05, Color("5a646e"))
	_box_along(c.metal, si, dx - 0.47, dx + 0.47, 0.02, 2.12, 0.03, 0.06, Color("8a929a"))
	stats.gates += 1


## Wandflächen ohne Öffnungen (Rechteck-Subtraktion über X-Schnitte) + Sockel
func _wall(c: Chunk, si: Dictionary, length: float, h: float, openings: Array, col: Color, style: String) -> void:
	var n: Vector3 = si.n
	var cuts: Array[float] = [float(si.a0), float(si.a1)]
	for o in openings:
		cuts.append(float(o.a0))
		cuts.append(float(o.a1))
	cuts.sort()
	var plinth_col := col.darkened(0.42)
	for i in range(cuts.size() - 1):
		var xa := cuts[i]
		var xb := cuts[i + 1]
		if xb - xa < 0.002:
			continue
		var holes: Array = []
		for o in openings:
			if float(o.a0) <= xa + 0.001 and float(o.a1) >= xb - 0.001:
				holes.append(Vector2(float(o.y0), float(o.y1)))
		holes.sort_custom(func(p: Vector2, q: Vector2) -> bool: return p.x < q.x)
		var y := 0.0
		for hole in holes + [Vector2(h, h)]:
			if hole.x > y + 0.002:
				_wall_quad(c, si, xa, xb, y, hole.x, col, plinth_col, n)
			y = maxf(y, hole.y)


func _wall_quad(c: Chunk, si: Dictionary, xa: float, xb: float, y0: float, y1: float, col: Color, plinth_col: Color, n: Vector3) -> void:
	# Sockel: unterer Streifen bis 0,45 m dunkler
	if y0 < 0.45:
		var ys := minf(0.45, y1)
		c.wall.quad4(at(si, xa, y0, 0.0), at(si, xb, y0, 0.0), at(si, xb, ys, 0.0), at(si, xa, ys, 0.0), n, plinth_col)
		if y1 <= 0.45:
			return
		y0 = 0.45
	c.wall.quad4(at(si, xa, y0, 0.0), at(si, xb, y0, 0.0), at(si, xb, y1, 0.0), at(si, xa, y1, 0.0), n, col)


## Fläche parallel zur Wand im Abstand d (nach außen gerichtet)
func _face(m: CityMesh, si: Dictionary, a0: float, a1: float, y0: float, y1: float, d: float, col: Color) -> void:
	m.quad4(at(si, a0, y0, d), at(si, a1, y0, d), at(si, a1, y1, d), at(si, a0, y1, d), si.n, col)


## Fenster/Balkontür/Schaufenster in der Öffnung
func _opening(c: Chunk, si: Dictionary, o: Dictionary, st: Dictionary, style: String, rng: RandomNumberGenerator, bd: Dictionary) -> void:
	var a0: float = o.a0
	var a1: float = o.a1
	var y0: float = o.y0
	var y1: float = o.y1
	var kind: String = o.kind
	var depth: float = 0.25 if kind == "shop" else float(st.depth)
	var n: Vector3 = si.n
	var u: Vector3 = si.u
	var reveal := Color(0.9, 0.89, 0.86) if style != "buero" else Color(0.55, 0.58, 0.62)
	# Laibung: links, rechts, oben, unten
	c.wall.quad4(at(si, a0, y0, -depth), at(si, a0, y0, 0.0), at(si, a0, y1, 0.0), at(si, a0, y1, -depth), u, reveal)
	c.wall.quad4(at(si, a1, y0, 0.0), at(si, a1, y0, -depth), at(si, a1, y1, -depth), at(si, a1, y1, 0.0), -u, reveal)
	c.wall.quad4(at(si, a0, y1, 0.0), at(si, a1, y1, 0.0), at(si, a1, y1, -depth), at(si, a0, y1, -depth), Vector3.DOWN, reveal * 0.85)
	c.wall.quad4(at(si, a0, y0, -depth), at(si, a1, y0, -depth), at(si, a1, y0, 0.0), at(si, a0, y0, 0.0), Vector3.UP, reveal)
	if kind == "shop":
		return
	var frame: Color = st.frame
	var g := depth - 0.02
	var w := a1 - a0
	var hgt := y1 - y0
	# Scheibe mit Raumtiefe; Vertexfarbe: Zufall Raum, Zufall Licht, Vorhang, Stockwerk
	var curtain := rng.randf() * 0.9 if style == "wohn" and rng.randf() < 0.65 else 0.0
	var col := Color(rng.randf(), rng.randf(), curtain, rng.randf())
	var gm := c.glass_home if style == "wohn" else (c.glass_office if style == "buero" else c.glass_home)
	if kind == "balcony":
		gm = c.glass_home
	gm.quad4(at(si, a0, y0, -g), at(si, a1, y0, -g), at(si, a1, y1, -g), at(si, a0, y1, -g), n, col, Rect2(0, 1, 1, -1), Vector2(w, hgt))
	# Rahmen und Sprosse/Kämpfer: sichtbare Profilflächen kurz vor der Scheibe (eine Fläche je Profil – die Tiefe
	# zeigt die Laibung; spart gegenüber Quadern ~80 % Geometrie)
	var fw := 0.06
	var fd := g - 0.03
	_face(c.trim, si, a0, a0 + fw, y0, y1, -fd, frame)
	_face(c.trim, si, a1 - fw, a1, y0, y1, -fd, frame)
	_face(c.trim, si, a0 + fw, a1 - fw, y1 - fw, y1, -fd, frame)
	_face(c.trim, si, a0 + fw, a1 - fw, y0, y0 + fw, -fd, frame)
	if st.mullion and kind == "win" and w > 0.9:
		var m := (a0 + a1) / 2.0
		_face(c.trim, si, m - 0.035, m + 0.035, y0 + fw, y1 - fw, -fd + 0.005, frame)
	if st.transom and kind == "win":
		var ty := y1 - hgt * 0.28
		_face(c.trim, si, a0 + fw, a1 - fw, ty - 0.03, ty + 0.03, -fd + 0.004, frame)
	if style == "buero":
		var m2 := (a0 + a1) / 2.0
		_face(c.trim, si, m2 - 0.025, m2 + 0.025, y0 + fw, y1 - fw, -fd + 0.005, frame)
	# Fensterbank (außen)
	if kind == "win" and style != "buero":
		_box_along(c.stone, si, a0 - 0.06, a1 + 0.06, y0 - 0.05, y0 + 0.01, -0.02, 0.07, Color(0.82, 0.81, 0.78))
	elif kind == "balcony":
		_balcony(c, si, a0 - 0.7, a1 + 0.7, y0)
	stats.windows += 1


func _balcony(c: Chunk, si: Dictionary, a0: float, a1: float, y: float) -> void:
	_box_along(c.stone, si, a0, a1, y - 0.15, y, 0.0, 1.25, Color(0.86, 0.85, 0.82))
	_box_along(c.glass_plain, si, a0 + 0.05, a1 - 0.05, y + 0.08, y + 1.02, 1.17, 1.21, Color(0.75, 0.82, 0.86))
	var dark := Color(0.26, 0.28, 0.3)
	_box_along(c.metal, si, a0, a1, y + 1.0, y + 1.06, 1.14, 1.25, dark)
	_box_along(c.metal, si, a0, a0 + 0.05, y, y + 1.06, 0.05, 1.25, dark)
	_box_along(c.metal, si, a1 - 0.05, a1, y, y + 1.06, 0.05, 1.25, dark)
	_box_along(c.metal, si, a0, a0 + 0.05, y + 1.0, y + 1.06, 0.05, 1.25, dark)
	_box_along(c.metal, si, a1 - 0.05, a1, y + 1.0, y + 1.06, 0.05, 1.25, dark)
	stats.balconies += 1


## Hauseingang (wie buildingEntrance in streetscape.ts); liefert den Türbereich (along) für die Fensterplanung
func _entrance(c: Chunk, bd: Dictionary, si: Dictionary, rng: RandomNumberGenerator, opts: Dictionary) -> Vector2:
	if opts.has("entrance"):
		return Vector2(INF, -INF)   # Kundengebäude: Tür/Klingel baut CustomerSite
	var mid := (float(si.a0) + float(si.a1)) / 2.0
	var frame := Color(0.93, 0.93, 0.91)
	match str(bd.type):
		"haus":
			var a := mid + (rng.randf() - 0.5) * 2.0
			var door_col: Color = [Color("5a3a26"), Color("2b3a4a"), Color("3a4a33"), Color("e8e4da")][rng.randi() % 4]
			_box_along(c.trim, si, a - 0.55, a + 0.55, 0.15, 2.3, 0.0, 0.04, frame)
			_box_along(c.trim, si, a - 0.48, a + 0.48, 0.15, 2.22, 0.02, 0.06, door_col)
			_box_along(c.metal, si, a + 0.3, a + 0.34, 1.0, 1.1, 0.06, 0.1, Color("c9b26a"))
			_box_along(c.stone, si, a - 0.8, a + 0.8, 0.0, 0.15, 0.0, 0.6, Color(0.8, 0.79, 0.76))
			_box_along(c.stone, si, a - 0.9, a + 0.9, 2.42, 2.52, 0.0, 1.0, Color(0.88, 0.88, 0.86))
			_label_house_number(c, si, a + 0.9, 1.9, bd)
			stats.doors += 1
			return Vector2(a - 0.8, a + 0.8)
		"mehrfamilienhaus":
			_box_along(c.trim, si, mid - 0.9, mid + 0.9, 0.15, 2.5, 0.0, 0.05, Color("33383e"))
			_box_along(c.glass_plain, si, mid - 0.8, mid + 0.8, 0.15, 2.4, 0.02, 0.06, Color("2e3a46"))
			_box_along(c.trim, si, mid - 0.03, mid + 0.03, 0.15, 2.4, 0.06, 0.08, Color("33383e"))
			_box_along(c.stone, si, mid - 1.2, mid + 1.2, 0.0, 0.15, 0.0, 0.8, Color(0.8, 0.79, 0.76))
			_box_along(c.stone, si, mid - 1.4, mid + 1.4, 2.6, 2.75, 0.0, 1.3, Color(0.88, 0.88, 0.86))
			_box_along(c.metal, si, mid + 1.0, mid + 1.25, 1.1, 1.5, 0.04, 0.07, Color("b8bec4"))
			_label_house_number(c, si, mid - 1.2, 2.2, bd)
			stats.doors += 1
			return Vector2(mid - 1.4, mid + 1.4)
		"buerohaus":
			_box_along(c.trim, si, mid - 1.4, mid + 1.4, 0.0, 2.7, 0.0, 0.06, Color("2a2e33"))
			_box_along(c.glass_plain, si, mid - 1.3, mid + 1.3, 0.02, 2.6, 0.03, 0.07, Color("2e3a46"))
			_box_along(c.trim, si, mid - 0.03, mid + 0.03, 0.02, 2.6, 0.07, 0.09, Color("2a2e33"))
			_box_along(c.trim, si, mid - 2.2, mid + 2.2, 2.9, 3.05, 0.0, 2.2, Color("3b4652"))
			stats.doors += 1
			return Vector2(mid - 2.2, mid + 2.2)
		"geschaeftshaus":
			# Hauseingang zu den Wohnungen/Büros: zwischen den Läden oder am Rand der Front
			return Vector2(INF, -INF)
	return Vector2(INF, -INF)


func _label_house_number(c: Chunk, si: Dictionary, along: float, y: float, bd: Dictionary) -> void:
	var num := 1 + (hash(str(bd.id)) % 98)
	var p := at(si, along, y, 0.03)
	var n: Vector3 = si.n
	c.labels.append([str(num), p, atan2(n.x, n.z), 34])


## Schaufenster: Ladeninneres, Rahmen, Tür, Markise, Ladenschild (wie streetscape.ts)
func _shopfront(c: Chunk, si: Dictionary, s: Dictionary) -> void:
	var a0: float = float(s.from) + 0.05
	var a1: float = float(s.to) - 0.05
	var len := a1 - a0
	var n: Vector3 = si.n
	var dark := Color("2a2e33")
	# Ladeninneres hinter Glas (Raumtiefe, Modus Laden)
	var col := Color(fposmod(float(s.from) * 0.137, 1.0), 0.1, 0.0, fposmod(float(s.to) * 0.31, 1.0))
	c.glass_shop.quad4(at(si, a0, 0.35, -0.12), at(si, a1, 0.35, -0.12), at(si, a1, 2.68, -0.12), at(si, a0, 2.68, -0.12), n, col, Rect2(0, 1, 1, -1), Vector2(len, 2.33))
	_box_along(c.trim, si, a0, a1, 0.0, 0.35, -0.14, 0.02, dark)
	_box_along(c.trim, si, a0, a1, 2.68, 2.8, -0.14, 0.02, dark)
	var posts := maxi(2, int(round(len / 2.6)))
	for k in posts + 1:
		var a := a0 + k * len / posts
		_box_along(c.trim, si, a - 0.05, a + 0.05, 0.35, 2.68, -0.14, -0.06, dark)
	# Tür im ersten Feld (dunkles Glas mit Griff)
	var d0 := a0 + 0.3
	_box_along(c.glass_plain, si, d0, d0 + 1.1, 0.02, 2.3, -0.1, -0.06, Color("1c1f23"))
	_box_along(c.metal, si, d0 + 0.85, d0 + 0.88, 0.9, 1.4, -0.06, -0.02, Color("b8bec4"))
	# Markise: gestreift (Vertexfarben), schräg von 3,05 m an der Wand auf 2,62 m in 0,95 m Abstand
	var awn := Color(str(s.get("awning", "#b23a32")))
	var light := awn.lerp(Color.WHITE, AWNINGS_LIGHT)
	var stripes := maxi(4, int(round(len / 0.5)))
	for k in stripes:
		var b0 := a0 + k * len / stripes
		var b1 := a0 + (k + 1) * len / stripes
		var cc := light if k % 2 == 1 else awn
		var nn := (n * 0.45 + Vector3.UP).normalized()
		c.awning.quad4(at(si, b0, 2.62, 0.95), at(si, b1, 2.62, 0.95), at(si, b1, 3.05, 0.05), at(si, b0, 3.05, 0.05), nn, cc)
	_box_along(c.awning, si, a0, a1, 2.45, 2.62, 0.93, 0.97, awn)
	# Ladenschild über der Markise
	var mid := (a0 + a1) / 2.0
	var sw := minf(len - 0.4, 4.6)
	_box_along(c.trim, si, mid - sw / 2.0, mid + sw / 2.0, 3.15, 3.7, 0.0, 0.05, Color("1d2228"))
	c.labels.append([str(s.get("name", "Laden")), at(si, mid, 3.42, 0.06), atan2(n.x, n.z), 64])
	stats.shops += 1


## ---------------------------------------------------------------- Zusammenführen
## mats: wall, trim, metal, stone, glass_home, glass_office, glass_shop, glass_plain, awning; Fernbox über far_kit_material
## liefert {near: [GeometryInstance3D], far: [GeometryInstance3D], labels: [Label3D]}
func commit(parent: Node3D, mats: Dictionary, far_material: Callable) -> Dictionary:
	var out := {"near": [], "far": [], "labels": []}
	for key: String in chunks.keys():
		var c: Chunk = chunks[key]
		var node := Node3D.new()
		node.name = "Block_" + key
		node.position = c.center
		parent.add_child(node)
		var surfaces := [["wall", c.wall], ["trim", c.trim], ["metal", c.metal], ["stone", c.stone], ["glass_home", c.glass_home], ["glass_office", c.glass_office], ["glass_shop", c.glass_shop], ["glass_plain", c.glass_plain], ["awning", c.awning]]
		for sf in surfaces:
			var m: CityMesh = sf[1]
			if m.is_empty():
				continue
			for i in m.v.size():
				m.v[i] -= c.center
			var mi := MeshInstance3D.new()
			mi.name = sf[0]
			mi.mesh = VegMesh.build([[m, mats[sf[0]]]])
			# Schatten: Wände, Balkone/Vordächer (stone), Markisen; nicht Scheiben, Rahmen, Beschläge
			var shadow: bool = sf[0] in ["wall", "stone", "awning"]
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			node.add_child(mi)
			out.near.append(mi)
		# Ferne: Texturbox je Block (Fensterraster-Material der bisherigen Welt)
		for k: String in c.far.keys():
			var fm: CityMesh = c.far[k]
			for i in fm.v.size():
				fm.v[i] -= c.center
			var fi := MeshInstance3D.new()
			fi.name = "Fern_" + k.replace(":", "_")
			fi.mesh = VegMesh.build([[fm, far_material.call(k)]])
			node.add_child(fi)
			out.far.append(fi)
		for lb in c.labels:
			var l := Label3D.new()
			l.text = lb[0]
			l.font_size = lb[3]
			l.pixel_size = 0.005
			l.outline_size = 6
			l.outline_modulate = Color(0, 0, 0, 0.5)
			l.modulate = Color(1, 0.97, 0.9)
			l.double_sided = false
			l.position = (lb[1] as Vector3) - c.center
			l.rotation.y = lb[2]
			l.visibility_range_end = 60.0
			node.add_child(l)
			out.labels.append(l)
	chunks.clear()   # Baudaten freigeben (Meshes liegen jetzt auf der Grafikkarte)
	return out
