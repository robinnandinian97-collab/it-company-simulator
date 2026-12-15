class_name VegTextures
extends RefCounted
## Vegetations-Texturen (G6a, GRAPHICS_UPGRADE.md Abschnitt 24): werden prozedural gezeichnet – keine fremden Dateien.
##  - foliage_atlas.png  2048 × 1536, 4 × 3 Zellen à 512 px mit Alpha: Blattzweige (Laub groß/klein, Nadeln, Hecke),
##                       Blumen (weiß, rot, Lavendel, gelb), Efeu/Bodendecker, Ziergras, Farn, Wildkräuter
##  - hedge_leaves.png   512 × 512 nahtlos, dichtes Heckenlaub (Kern der Hecken und Kugelsträucher)
##  - birch_bark.png     256 × 256 nahtlos, Birkenrinde
## Erzeugt einmalig mit `scripts/tools/make_vegetation_textures.gd` (Ergebnis liegt im Repository, importiert mit
## Mipmaps und GPU-Kompression). Fehlen die Dateien, werden die Bilder beim Start im Speicher erzeugt (langsamer).

const DIR := "res://assets/textures/vegetation/"
const ATLAS_FILE := DIR + "foliage_atlas.png"
const HEDGE_FILE := DIR + "hedge_leaves.png"
const BIRCH_FILE := DIR + "birch_bark.png"
const CELL := 512
const COLS := 4
const ROWS := 3

## Zellen des Atlas
const BROAD := 0
const SMALL := 1
const NEEDLE := 2
const HEDGE := 3
const FLOWER_WHITE := 4
const FLOWER_RED := 5
const LAVENDER := 6
const IVY := 7
const GRASS_TALL := 8
const FERN := 9
const FLOWER_YELLOW := 10
const WILD := 11

## Blattformen
const SHAPE_OVATE := 0
const SHAPE_LANCE := 1
const SHAPE_ROUND := 2
const SHAPE_NEEDLE := 3

static var _cache := {}


## UV-Rechteck einer Atlaszelle (leicht eingerückt gegen Überlauf der Nachbarzelle in den Mipmaps)
static func cell_rect(i: int) -> Rect2:
	var inset := 3.0 / float(CELL * COLS)
	var cw := 1.0 / COLS
	var ch := 1.0 / ROWS
	return Rect2(float(i % COLS) * cw + inset, float(i / COLS) * ch + inset, cw - inset * 2.0, ch - inset * 2.0)


static func atlas() -> Texture2D:
	return _load_or_make(ATLAS_FILE, func() -> Image: return make_atlas())


static func hedge() -> Texture2D:
	return _load_or_make(HEDGE_FILE, func() -> Image: return make_hedge())


static func birch() -> Texture2D:
	return _load_or_make(BIRCH_FILE, func() -> Image: return make_birch())


static func _load_or_make(path: String, gen: Callable) -> Texture2D:
	if _cache.has(path):
		return _cache[path]
	var t: Texture2D = null
	if ResourceLoader.exists(path):
		t = load(path)
	if t == null:
		push_warning("Vegetationstextur fehlt (%s) – wird im Speicher erzeugt" % path)
		var img: Image = gen.call()
		img.generate_mipmaps()
		t = ImageTexture.create_from_image(img)
	_cache[path] = t
	return t


## ---------------------------------------------------------------- Zeichenfläche
class Canvas:
	var w: int
	var h: int
	var d := PackedByteArray()

	func _init(width: int, height: int, bg := Color(0, 0, 0, 0)) -> void:
		w = width
		h = height
		d.resize(w * h * 4)
		var r := int(bg.r * 255.0)
		var g := int(bg.g * 255.0)
		var b := int(bg.b * 255.0)
		var a := int(bg.a * 255.0)
		for i in w * h:
			d[i * 4] = r
			d[i * 4 + 1] = g
			d[i * 4 + 2] = b
			d[i * 4 + 3] = a

	## Pixel mit Deckkraft a (0..1) über den Bestand legen
	func put(x: int, y: int, r: float, g: float, b: float, a: float) -> void:
		var i := (y * w + x) * 4
		if a >= 0.995:
			d[i] = clampi(int(r * 255.0), 0, 255)
			d[i + 1] = clampi(int(g * 255.0), 0, 255)
			d[i + 2] = clampi(int(b * 255.0), 0, 255)
			d[i + 3] = 255
			return
		var da := d[i + 3] / 255.0
		var oa := a + da * (1.0 - a)
		if oa <= 0.0001:
			return
		var k := a / oa
		d[i] = clampi(int(lerpf(d[i] / 255.0, r, k) * 255.0), 0, 255)
		d[i + 1] = clampi(int(lerpf(d[i + 1] / 255.0, g, k) * 255.0), 0, 255)
		d[i + 2] = clampi(int(lerpf(d[i + 2] / 255.0, b, k) * 255.0), 0, 255)
		d[i + 3] = clampi(int(oa * 255.0), 0, 255)

	## Blatt: Ansatz (bx, by), Richtung ang, Länge/Breite in px. clip = erlaubter Bereich; wrap = nahtlos (Kacheln)
	## col_tip: Farbe zur Spitze hin (Ziergras: grün → strohfarben)
	func leaf(bx: float, by: float, ang: float, length: float, width: float, col: Color, clip: Rect2i, shape := 0, wrap := false, col_tip := Color(0, 0, 0, 0), veins := true) -> void:
		var dx := cos(ang)
		var dy := sin(ang)
		var px := -dy
		var py := dx
		var tx := bx + dx * length
		var ty := by + dy * length
		var half := width * 0.5
		var x0 := int(floor(minf(bx, tx) - half - 1.0))
		var x1 := int(ceil(maxf(bx, tx) + half + 1.0))
		var y0 := int(floor(minf(by, ty) - half - 1.0))
		var y1 := int(ceil(maxf(by, ty) + half + 1.0))
		if not wrap:
			x0 = maxi(x0, clip.position.x)
			y0 = maxi(y0, clip.position.y)
			x1 = mini(x1, clip.end.x - 1)
			y1 = mini(y1, clip.end.y - 1)
		var tipc := col_tip if col_tip.a > 0.0 else col
		for y in range(y0, y1 + 1):
			for x in range(x0, x1 + 1):
				var rx := x + 0.5 - bx
				var ry := y + 0.5 - by
				var u := (rx * dx + ry * dy) / length
				if u < 0.0 or u > 1.0:
					continue
				var hw: float
				match shape:
					SHAPE_LANCE:
						hw = pow(sin(PI * clampf(u * 0.5 + 0.5, 0.0, 1.0)), 0.9) * minf(1.0, u * 6.0 + 0.25)
					SHAPE_ROUND:
						hw = sqrt(maxf(0.0, 1.0 - pow(u * 2.0 - 1.0, 2.0)))
					SHAPE_NEEDLE:
						hw = minf(1.0, (1.0 - u) * 5.0) * minf(1.0, u * 8.0 + 0.3)
					_:
						hw = pow(sin(PI * u), 0.75) * (1.0 - 0.2 * u)
				var v := (rx * px + ry * py) / half
				var av := absf(v)
				if av > hw:
					continue
				var edge_px := (hw - av) * half
				var a := clampf(edge_px + 0.35, 0.0, 1.0)
				var shade := 0.9 + 0.12 * clampf(v, -1.0, 1.0)
				shade *= 0.9 + 0.16 * u
				if veins and width > 7.0:
					if av < 0.07 and u < 0.92:
						shade *= 0.8
					elif av > 0.12 and fposmod(u * 8.0 - av * 1.7, 1.0) < 0.07:
						shade *= 0.9
				if edge_px < 1.4:
					shade *= 0.86
				var c := col.lerp(tipc, u)
				var xx := x
				var yy := y
				if wrap:
					xx = posmod(x, w)
					yy = posmod(y, h)
				put(xx, yy, c.r * shade, c.g * shade, c.b * shade, a)

	## Stängel/Zweig als Kapsel von (x0,y0) nach (x1,y1), Dicke w0 → w1 (px)
	func stem(x0: float, y0: float, x1: float, y1: float, w0: float, w1: float, col: Color, clip: Rect2i, wrap := false) -> void:
		var bx0 := int(floor(minf(x0, x1) - maxf(w0, w1) - 1.0))
		var bx1 := int(ceil(maxf(x0, x1) + maxf(w0, w1) + 1.0))
		var by0 := int(floor(minf(y0, y1) - maxf(w0, w1) - 1.0))
		var by1 := int(ceil(maxf(y0, y1) + maxf(w0, w1) + 1.0))
		if not wrap:
			bx0 = maxi(bx0, clip.position.x)
			by0 = maxi(by0, clip.position.y)
			bx1 = mini(bx1, clip.end.x - 1)
			by1 = mini(by1, clip.end.y - 1)
		var sx := x1 - x0
		var sy := y1 - y0
		var len2 := maxf(sx * sx + sy * sy, 0.0001)
		for y in range(by0, by1 + 1):
			for x in range(bx0, bx1 + 1):
				var t := clampf(((x + 0.5 - x0) * sx + (y + 0.5 - y0) * sy) / len2, 0.0, 1.0)
				var cx := x0 + sx * t
				var cy := y0 + sy * t
				var dist := Vector2(x + 0.5 - cx, y + 0.5 - cy).length()
				var r := lerpf(w0, w1, t) * 0.5
				if dist > r + 0.5:
					continue
				var a := clampf(r + 0.5 - dist, 0.0, 1.0)
				var shade := 1.0 - 0.35 * (dist / maxf(r, 0.5))
				var xx := posmod(x, w) if wrap else x
				var yy := posmod(y, h) if wrap else y
				put(xx, yy, col.r * shade, col.g * shade, col.b * shade, a)

	func disc(cx: float, cy: float, r: float, col: Color, clip: Rect2i) -> void:
		for y in range(maxi(int(cy - r - 1.0), clip.position.y), mini(int(cy + r + 2.0), clip.end.y)):
			for x in range(maxi(int(cx - r - 1.0), clip.position.x), mini(int(cx + r + 2.0), clip.end.x)):
				var dist := Vector2(x + 0.5 - cx, y + 0.5 - cy).length()
				if dist > r + 0.5:
					continue
				var shade := 1.0 - 0.25 * (dist / maxf(r, 0.5))
				put(x, y, col.r * shade, col.g * shade, col.b * shade, clampf(r + 0.5 - dist, 0.0, 1.0))

	func image() -> Image:
		return Image.create_from_data(w, h, false, Image.FORMAT_RGBA8, d)


static func _green(rng: RandomNumberGenerator, h0 := 0.22, h1 := 0.30, v0 := 0.42, v1 := 0.78) -> Color:
	return Color.from_hsv(rng.randf_range(h0, h1), rng.randf_range(0.55, 0.78), rng.randf_range(v0, v1))


## ---------------------------------------------------------------- Atlas
static func make_atlas() -> Image:
	var c := Canvas.new(CELL * COLS, CELL * ROWS)
	var rng := RandomNumberGenerator.new()
	rng.seed = 20261125
	for i in COLS * ROWS:
		var clip := Rect2i((i % COLS) * CELL, (i / COLS) * CELL, CELL, CELL)
		match i:
			BROAD:
				_twig(c, clip, rng, 46, 64.0, 112.0, 0.5, SHAPE_OVATE, 0.22, 0.30)
			SMALL:
				_twig(c, clip, rng, 115, 32.0, 52.0, 0.55, SHAPE_OVATE, 0.20, 0.27)
			NEEDLE:
				_needles(c, clip, rng)
			HEDGE:
				_hedge_spray(c, clip, rng)
			FLOWER_WHITE:
				_flowers(c, clip, rng, "daisy")
			FLOWER_RED:
				_flowers(c, clip, rng, "tulip")
			LAVENDER:
				_lavender(c, clip, rng)
			IVY:
				_ivy(c, clip, rng)
			GRASS_TALL:
				_tall_grass(c, clip, rng)
			FERN:
				_fern(c, clip, rng)
			FLOWER_YELLOW:
				_flowers(c, clip, rng, "yellow")
			WILD:
				_wild(c, clip, rng)
	return c.image()


## Zweig mit Blättern: Stiel von unten Mitte nach oben, Seitenzweige, Blätter an den Zweigen
static func _twig(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator, leaves: int, lmin: float, lmax: float, wratio: float, shape: int, h0: float, h1: float) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	var bark := Color(0.32, 0.25, 0.17)
	var base := Vector2(ox + CELL * 0.5, oy + CELL - 6.0)
	var top := Vector2(ox + CELL * (0.5 + rng.randf_range(-0.06, 0.06)), oy + CELL * 0.14)
	c.stem(base.x, base.y, top.x, top.y, 7.0, 2.5, bark, clip)
	var points: Array[Vector2] = []
	var dirs: Array[float] = []
	var branches := 6
	for k in branches:
		var t := 0.18 + 0.75 * float(k) / float(branches - 1)
		var p := base.lerp(top, t)
		var side := -1.0 if k % 2 == 0 else 1.0
		var ang := -PI / 2.0 + side * rng.randf_range(0.6, 1.05)
		var blen := CELL * rng.randf_range(0.2, 0.32) * (1.15 - t * 0.5)
		var e := p + Vector2(cos(ang), sin(ang)) * blen
		e.x = clampf(e.x, ox + 30.0, ox + CELL - 30.0)
		e.y = clampf(e.y, oy + 30.0, oy + CELL - 30.0)
		c.stem(p.x, p.y, e.x, e.y, 3.5, 1.5, bark, clip)
		for j in 4:
			points.append(p.lerp(e, 0.35 + 0.22 * j))
			dirs.append(ang)
	points.append(top)
	dirs.append(-PI / 2.0)
	# Blätter: von hinten (dunkler) nach vorne (heller)
	for n in leaves:
		var k := rng.randi() % points.size()
		var p := points[k]
		var ang := dirs[k] + rng.randf_range(-1.1, 1.1)
		var length := rng.randf_range(lmin, lmax)
		var bright := lerpf(0.42, 0.82, float(n) / float(leaves))
		var col := _green(rng, h0, h1, bright - 0.08, bright + 0.08)
		var tip := p + Vector2(cos(ang), sin(ang)) * length
		if tip.x < ox + 4.0 or tip.x > ox + CELL - 4.0 or tip.y < oy + 4.0 or tip.y > oy + CELL - 4.0:
			ang = dirs[k]
			length *= 0.7
		c.leaf(p.x, p.y, ang, length, length * wratio, col, clip, shape)


static func _needles(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	var bark := Color(0.30, 0.22, 0.14)
	# Hauptast von unten nach oben, Seitenäste fächerförmig, dichte Nadeln beidseitig
	var base := Vector2(ox + CELL * 0.5, oy + CELL - 6.0)
	var top := Vector2(ox + CELL * 0.5, oy + 14.0)
	var axes: Array = [[base, top]]
	for k in 7:
		var t := 0.12 + 0.12 * k
		var p := base.lerp(top, t)
		for side in [-1.0, 1.0]:
			var ang: float = -PI / 2.0 + side * rng.randf_range(0.7, 1.1)
			var l := CELL * 0.36 * (1.05 - t * 0.7)
			var e := p + Vector2(cos(ang), sin(ang)) * l
			e.x = clampf(e.x, ox + 18.0, ox + CELL - 18.0)
			axes.append([p, e])
	for ax in axes:
		var a: Vector2 = ax[0]
		var b: Vector2 = ax[1]
		c.stem(a.x, a.y, b.x, b.y, 4.0, 1.5, bark, clip)
	for ax in axes:
		var a: Vector2 = ax[0]
		var b: Vector2 = ax[1]
		var dir := (b - a).normalized()
		var ang0 := atan2(dir.y, dir.x)
		var steps := int((b - a).length() / 4.0)
		for s in steps:
			var p := a.lerp(b, float(s) / float(maxi(steps, 1)))
			for side in [-1.0, 1.0]:
				var ang: float = ang0 + side * rng.randf_range(0.55, 1.0)
				var col := Color.from_hsv(rng.randf_range(0.30, 0.38), rng.randf_range(0.5, 0.7), rng.randf_range(0.3, 0.6))
				c.leaf(p.x, p.y, ang, rng.randf_range(26.0, 40.0), 4.0, col, clip, SHAPE_NEEDLE, false, Color(0, 0, 0, 0), false)


static func _hedge_spray(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	var center := Vector2(ox + CELL * 0.5, oy + CELL * 0.52)
	var bark := Color(0.3, 0.24, 0.16)
	for k in 9:
		var ang := -PI / 2.0 + rng.randf_range(-1.3, 1.3)
		var e := center + Vector2(cos(ang), sin(ang)) * CELL * rng.randf_range(0.25, 0.4)
		c.stem(ox + CELL * 0.5, oy + CELL - 8.0, e.x, e.y, 4.0, 1.5, bark, clip)
	var n := 150
	for i in n:
		var r := sqrt(rng.randf()) * CELL * 0.42
		var a := rng.randf() * TAU
		var p := center + Vector2(cos(a), sin(a) * 0.9) * r
		var length := rng.randf_range(28.0, 44.0)
		var bright := lerpf(0.35, 0.8, float(i) / float(n))
		c.leaf(p.x, p.y, rng.randf() * TAU, length, length * 0.55, _green(rng, 0.2, 0.28, bright - 0.07, bright + 0.07), clip, SHAPE_OVATE)


static func _flowers(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator, kind: String) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	# Blattwerk am Boden (schmale Blätter), darüber Stängel mit Blüten
	for i in 26:
		var bx := ox + CELL * rng.randf_range(0.3, 0.7)
		var ang := -PI / 2.0 + rng.randf_range(-0.9, 0.9)
		var length := rng.randf_range(110.0, 220.0)
		c.leaf(bx, oy + CELL - 4.0, ang, length, rng.randf_range(16.0, 26.0), _green(rng, 0.23, 0.3, 0.35, 0.62), clip, SHAPE_LANCE)
	var heads := 9 if kind != "tulip" else 7
	for i in heads:
		var hx := ox + CELL * rng.randf_range(0.14, 0.86)
		var hy := oy + CELL * rng.randf_range(0.12, 0.48)
		c.stem(ox + CELL * 0.5 + rng.randf_range(-40.0, 40.0), oy + CELL - 4.0, hx, hy, 5.0, 3.0, Color(0.27, 0.42, 0.16), clip)
		match kind:
			"daisy":
				var petals := 14
				var pr := rng.randf_range(30.0, 42.0)
				for p in petals:
					var a := TAU * p / petals + rng.randf_range(-0.1, 0.1)
					var w := Color(0.96, 0.96, 0.93) * rng.randf_range(0.9, 1.0)
					c.leaf(hx, hy, a, pr, pr * 0.34, Color(w.r, w.g, w.b), clip, SHAPE_LANCE, false, Color(0, 0, 0, 0), false)
				c.disc(hx, hy, pr * 0.3, Color(0.95, 0.75, 0.15), clip)
			"yellow":
				var petals := 12
				var pr := rng.randf_range(34.0, 46.0)
				for p in petals:
					var a := TAU * p / petals + rng.randf_range(-0.12, 0.12)
					c.leaf(hx, hy, a, pr, pr * 0.36, Color.from_hsv(rng.randf_range(0.1, 0.14), 0.9, rng.randf_range(0.85, 1.0)), clip, SHAPE_LANCE, false, Color(0, 0, 0, 0), false)
				c.disc(hx, hy, pr * 0.32, Color(0.25, 0.15, 0.07), clip)
			"tulip":
				var hue := [0.0, 0.97, 0.03, 0.9, 0.08][i % 5] as float
				var col := Color.from_hsv(hue, rng.randf_range(0.75, 0.9), rng.randf_range(0.75, 0.95))
				var size := rng.randf_range(44.0, 60.0)
				for p in 3:
					var a := -PI / 2.0 + (float(p) - 1.0) * 0.42
					c.leaf(hx, hy + size * 0.5, a, size, size * 0.62, col * (0.85 + 0.1 * p), clip, SHAPE_OVATE, false, Color(0, 0, 0, 0), false)


static func _lavender(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	for i in 30:
		var bx := ox + CELL * rng.randf_range(0.32, 0.68)
		var ang := -PI / 2.0 + rng.randf_range(-0.8, 0.8)
		c.leaf(bx, oy + CELL - 4.0, ang, rng.randf_range(80.0, 150.0), 9.0, Color.from_hsv(0.28, 0.25, rng.randf_range(0.4, 0.6)), clip, SHAPE_LANCE, false, Color(0, 0, 0, 0), false)
	for i in 16:
		var ang := -PI / 2.0 + rng.randf_range(-0.55, 0.55)
		var l := rng.randf_range(300.0, 460.0)
		var bx := ox + CELL * 0.5 + rng.randf_range(-30.0, 30.0)
		var by := oy + CELL - 4.0
		var ex := clampf(bx + cos(ang) * l, ox + 20.0, ox + CELL - 20.0)
		var ey := maxf(by + sin(ang) * l, oy + 16.0)
		c.stem(bx, by, ex, ey, 3.5, 2.0, Color(0.38, 0.45, 0.3), clip)
		for k in 14:
			var t := 0.62 + 0.38 * k / 13.0
			var px := lerpf(bx, ex, t)
			var py := lerpf(by, ey, t)
			for s in [-1.0, 1.0]:
				var col := Color.from_hsv(rng.randf_range(0.72, 0.77), rng.randf_range(0.45, 0.65), rng.randf_range(0.55, 0.8))
				c.leaf(px, py, ang + s * 0.9 + PI, 11.0, 9.0, col, clip, SHAPE_ROUND, false, Color(0, 0, 0, 0), false)


static func _ivy(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	# von oben gesehen: dichte Polster aus rundlichen Blättern (Efeu, Immergrün, Klee) – liegende Karten
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	var center := Vector2(ox + CELL * 0.5, oy + CELL * 0.5)
	for i in 230:
		var r := sqrt(rng.randf()) * CELL * 0.44
		var a := rng.randf() * TAU
		var p := center + Vector2(cos(a), sin(a)) * r
		var length := rng.randf_range(34.0, 56.0)
		var bright := lerpf(0.3, 0.7, float(i) / 230.0)
		var col := Color.from_hsv(rng.randf_range(0.24, 0.33), rng.randf_range(0.55, 0.75), bright)
		# Efeublatt: drei überlappende Lappen
		var ang := rng.randf() * TAU
		for lobe in [-0.6, 0.0, 0.6]:
			c.leaf(p.x, p.y, ang + lobe, length * (1.0 if lobe == 0.0 else 0.75), length * 0.7, col, clip, SHAPE_OVATE)


static func _tall_grass(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	for i in 70:
		var bx := ox + CELL * 0.5 + rng.randf_range(-36.0, 36.0)
		var ang := -PI / 2.0 + rng.randf_range(-0.75, 0.75)
		var length := rng.randf_range(260.0, 480.0)
		var base := Color.from_hsv(rng.randf_range(0.2, 0.27), rng.randf_range(0.5, 0.7), rng.randf_range(0.35, 0.6))
		var tip := Color.from_hsv(rng.randf_range(0.11, 0.15), rng.randf_range(0.35, 0.55), rng.randf_range(0.7, 0.88))
		# Halm in zwei Abschnitten, der obere biegt nach außen über
		var mid := Vector2(bx + cos(ang) * length * 0.55, oy + CELL - 4.0 + sin(ang) * length * 0.55)
		c.leaf(bx, oy + CELL - 4.0, ang, length * 0.6, rng.randf_range(10.0, 15.0), base, clip, SHAPE_NEEDLE, false, base.lerp(tip, 0.4), false)
		var ang2 := ang + signf(ang + PI / 2.0) * rng.randf_range(0.15, 0.5)
		c.leaf(mid.x, mid.y, ang2, length * 0.45, rng.randf_range(8.0, 12.0), base.lerp(tip, 0.4), clip, SHAPE_NEEDLE, false, tip, false)


static func _fern(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	var base := Vector2(ox + CELL * 0.5, oy + CELL - 6.0)
	for f in 7:
		var ang := -PI / 2.0 + (float(f) - 3.0) * 0.27 + rng.randf_range(-0.08, 0.08)
		var l := CELL * rng.randf_range(0.7, 0.88)
		var e := base + Vector2(cos(ang), sin(ang)) * l
		e.x = clampf(e.x, ox + 30.0, ox + CELL - 30.0)
		e.y = maxf(e.y, oy + 12.0)
		c.stem(base.x, base.y, e.x, e.y, 4.0, 1.5, Color(0.3, 0.38, 0.16), clip)
		var dir := (e - base).normalized()
		var a0 := atan2(dir.y, dir.x)
		var n := 18
		for k in n:
			var t := 0.12 + 0.88 * float(k) / float(n)
			var p := base.lerp(e, t)
			var pl := (1.0 - t) * 70.0 + 12.0
			for s in [-1.0, 1.0]:
				var col := Color.from_hsv(rng.randf_range(0.24, 0.3), 0.7, rng.randf_range(0.4, 0.7))
				c.leaf(p.x, p.y, a0 + s * 1.15, pl, pl * 0.36, col, clip, SHAPE_LANCE, false, Color(0, 0, 0, 0), false)


static func _wild(c: Canvas, clip: Rect2i, rng: RandomNumberGenerator) -> void:
	var ox := float(clip.position.x)
	var oy := float(clip.position.y)
	# Wildkräuter: Gräser, Kleeblätter, Löwenzahnblätter, kleine Blüten (weiß, violett, gelb)
	for i in 40:
		var bx := ox + CELL * rng.randf_range(0.25, 0.75)
		c.leaf(bx, oy + CELL - 4.0, -PI / 2.0 + rng.randf_range(-0.7, 0.7), rng.randf_range(120.0, 300.0), rng.randf_range(7.0, 11.0), _green(rng, 0.2, 0.28, 0.35, 0.65), clip, SHAPE_NEEDLE, false, Color(0, 0, 0, 0), false)
	for i in 10:
		var bx := ox + CELL * rng.randf_range(0.3, 0.7)
		c.leaf(bx, oy + CELL - 4.0, -PI / 2.0 + rng.randf_range(-1.3, 1.3), rng.randf_range(90.0, 140.0), 30.0, _green(rng, 0.22, 0.28, 0.4, 0.6), clip, SHAPE_LANCE)
	for i in 14:
		var hx := ox + CELL * rng.randf_range(0.12, 0.88)
		var hy := oy + CELL * rng.randf_range(0.15, 0.6)
		c.stem(ox + CELL * 0.5 + rng.randf_range(-50.0, 50.0), oy + CELL - 4.0, hx, hy, 3.0, 2.0, Color(0.3, 0.42, 0.18), clip)
		var cols := [Color(0.97, 0.97, 0.95), Color(0.62, 0.45, 0.8), Color(0.98, 0.82, 0.2), Color(0.9, 0.55, 0.75)]
		var col: Color = cols[i % cols.size()]
		var pr := rng.randf_range(10.0, 17.0)
		for p in 6:
			c.leaf(hx, hy, TAU * p / 6.0, pr, pr * 0.7, col, clip, SHAPE_ROUND, false, Color(0, 0, 0, 0), false)
		c.disc(hx, hy, pr * 0.3, Color(0.95, 0.8, 0.25), clip)


## ---------------------------------------------------------------- Heckenlaub (nahtlos, deckend)
static func make_hedge() -> Image:
	var size := 512
	var c := Canvas.new(size, size, Color(0.05, 0.07, 0.035, 1.0))
	var rng := RandomNumberGenerator.new()
	rng.seed = 7711
	var clip := Rect2i(0, 0, size, size)
	# Zweige im Dunkel
	for i in 60:
		var x := rng.randf() * size
		var y := rng.randf() * size
		var a := rng.randf() * TAU
		c.stem(x, y, x + cos(a) * 60.0, y + sin(a) * 60.0, 3.0, 1.5, Color(0.16, 0.12, 0.08), clip, true)
	var n := 1300
	for i in n:
		var length := rng.randf_range(20.0, 36.0)
		var bright := lerpf(0.18, 0.78, pow(float(i) / float(n), 0.8))
		c.leaf(rng.randf() * size, rng.randf() * size, rng.randf() * TAU, length, length * 0.56, _green(rng, 0.2, 0.29, bright - 0.06, bright + 0.06), clip, SHAPE_OVATE, true)
	return c.image()


## ---------------------------------------------------------------- Birkenrinde (nahtlos)
static func make_birch() -> Image:
	var size := 256
	var c := Canvas.new(size, size, Color(0.86, 0.85, 0.81, 1.0))
	var rng := RandomNumberGenerator.new()
	rng.seed = 4242
	var clip := Rect2i(0, 0, size, size)
	# feine Helligkeitsstreifen (quer), dunkle Lentizellen (quer), einzelne große dunkle Flecken
	for i in 220:
		var y := rng.randf() * size
		var x := rng.randf() * size
		var l := rng.randf_range(20.0, 90.0)
		var g := rng.randf_range(0.74, 0.95)
		c.leaf(x, y, 0.0, l, rng.randf_range(2.0, 5.0), Color(g, g * 0.99, g * 0.95), clip, SHAPE_NEEDLE, true, Color(0, 0, 0, 0), false)
	for i in 150:
		var y := rng.randf() * size
		var x := rng.randf() * size
		var l := rng.randf_range(6.0, 30.0)
		var g := rng.randf_range(0.1, 0.3)
		c.leaf(x, y, rng.randf_range(-0.05, 0.05), l, rng.randf_range(1.5, 3.5), Color(g, g * 0.95, g * 0.9), clip, SHAPE_NEEDLE, true, Color(0, 0, 0, 0), false)
	for i in 9:
		var y := rng.randf() * size
		var x := rng.randf() * size
		var l := rng.randf_range(20.0, 55.0)
		c.leaf(x, y, rng.randf_range(-0.2, 0.2), l, rng.randf_range(8.0, 18.0), Color(0.12, 0.11, 0.1), clip, SHAPE_ROUND, true, Color(0, 0, 0, 0), false)
	return c.image()
